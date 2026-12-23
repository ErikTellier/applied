// The arrow (docs/specs/arrows.md, arrow-shaping.md, arrow-text.md, arrow-heads-and-curves.md)
// and its snapshot as the server bakes it, byte for byte as packages/contracts/src/board.arrow.ts
// encodes version 5: a header of 16 bytes ("ARW1", the version, the count, the bends of them
// all), then the ids, the ends' bricks (u32, 0 when free), x0, y0, x1, y1, at0, at1 and the
// labels' places (f32), the texts' offsets (u32, count + 1), every arrow's bends (f32 x, y), each
// arrow's number of bends (u8), the flags (u8: sides, thick, dashed, the route in bits 6–7), the
// styles (u8: the text's size in bits 0–1, the colour in bits 2–4,
// docs/specs/diamond-and-colours.md) and the heads (u8: the start's kind in bits 0–3, the end's
// in bits 4–7), then the texts as one block of UTF-8. Version 4 has no heads column, its flags'
// bits 6–7 a head at each end (read as Arrow heads, the route an elbow); version 3 is version 4
// with no colour, read as arrows in Ink. Version 6 (docs/specs/groups.md) follows the texts with
// padding to a multiple of 4, then the arrows' groups: their offsets (u32, count + 1), then the
// groups' ids (u32), from the outermost to the innermost; version 5 is read as arrows in no group.
// Version 7 (docs/specs/lock.md) marks a locked arrow by its style's bit 5; version 6 is read as
// arrows unlocked. Version 8 (docs/specs/insides.md) holds the places and the bends as float64,
// so an arrow of an inside's region, past 2^30, keeps its 1/32 step: after the header, x0, y0, x1,
// y1 (f64), every arrow's bends (f64 x, y), then the ids, the ends' bricks (u32), at0, at1 and
// the labels' places (f32), the texts' offsets, and the rest as before; version 7 is read with its
// float32 places widened. Version 9 (docs/specs/free-anchors.md) follows the groups with the ends'
// hosts: two columns of `count` u32, the arrow the start and the end sit on (0 for none); the
// style's bit 6 marks a carried start and bit 7 a carried end. Version 8 is read with no host and
// nothing carried. Version 10 (docs/specs/free-values.md) follows the hosts with the arrows'
// colours, one byte an arrow (0 to 254: the theme's 0 to 7, then the board's own), padded to a
// multiple of 4; the style's bits 2–4 then hold the colour only when it is the theme's. Version 9
// is read with its colour from the style.
//
// Version 11 (docs/specs/figma-like-pocs.md, the Storage) follows the colours with four u8
// columns: the line's own width in half units (0 for Thin or Thick), the label's own size in board
// units (0 for its preset's), the label's line height in percent (0 for the default) and the line's
// kind (bit 0: dotted, its flags then dashed). Version 10 and before are read with every one 0.
//
// Version 12 (docs/specs/layouts-without-limits.md, step 2) follows them with the arrows that have a
// place of their own among the bricks: their count (u32), their indexes and their orders (u32 each).
// Every other arrow is drawn over all the bricks, as those of version 11 and before.
//
// Version 13 (docs/specs/layers-and-modes.md) follows them with the arrows hidden or given a name:
// their count (u32), their indexes (u32 each), their flags (u8 each: bit 0 hidden, bit 1 named),
// zero to three bytes to a multiple of 4, then each name's length in bytes (u16) and its UTF-8, zero
// to three bytes ending the snapshot on a multiple of 4. Version 12 and before are read with neither.
// The same list holds a database page's relations (docs/specs/database-diagram.md): bit 2, the
// definition after the name, its length on four bytes. A snapshot of a board without one holds what it
// held before that bit, so the version did not change.

use crate::brick::{FIRST_BOARD_COLOR, group_rule};

/// The sides of a brick, by value: top, right, bottom, left.
pub const SIDE_N: u8 = 0;
pub const SIDE_E: u8 = 1;
pub const SIDE_S: u8 = 2;
pub const SIDE_W: u8 = 3;

/// The heads an end may have, by value (docs/specs/arrow-heads-and-curves.md), as the front's
/// HEAD_NONE to HEAD_ZERO_OR_MANY; a head is 0 to HEAD_KINDS - 1.
pub const HEAD_NONE: u8 = 0;
pub const HEAD_ARROW: u8 = 1;
pub const HEAD_OPEN_ARROW: u8 = 2;
pub const HEAD_TRIANGLE: u8 = 3;
pub const HEAD_DIAMOND: u8 = 4;
pub const HEAD_OPEN_DIAMOND: u8 = 5;
pub const HEAD_DOT: u8 = 6;
pub const HEAD_CIRCLE: u8 = 7;
pub const HEAD_BAR: u8 = 8;
pub const HEAD_MANY: u8 = 9;
pub const HEAD_ONE: u8 = 10;
pub const HEAD_ZERO_OR_ONE: u8 = 11;
pub const HEAD_ONE_OR_MANY: u8 = 12;
pub const HEAD_ZERO_OR_MANY: u8 = 13;
pub const HEAD_KINDS: u8 = 14;

/// The routes, by value: right angles, one straight line, a curve; a route is 0 to ROUTES - 1.
pub const ROUTE_ELBOW: u8 = 0;
pub const ROUTE_STRAIGHT: u8 = 1;
pub const ROUTE_CURVED: u8 = 2;
pub const ROUTES: u8 = 3;

/// The widths an arrow may have.
pub const ARROW_THIN: u8 = 1;
pub const ARROW_THICK: u8 = 2;

/// A label's size and place when none is given: M, the middle of the route.
pub const ARROW_TEXT_SIZE: u8 = 1;
pub const LABEL_MIDDLE: f64 = 0.5;

/// The most bends an arrow keeps.
pub const MAX_BENDS: usize = 16;

/// The snapshot's magic, version and sizes.
pub const ARROWS_MAGIC: &[u8; 4] = b"ARW1";
pub const ARROWS_VERSION: u32 = 13;

/// The version before the arrows hidden and named (docs/specs/layers-and-modes.md): read with
/// neither.
pub const ARROWS_VERSION_BEFORE_LAYERS: u32 = 12;

// The flags of an arrow hidden, and of one with a name (version 13)
const HIDDEN_ARROW: u8 = 1;
const NAMED_ARROW: u8 = 2;
// The flag of a relation, an arrow with a definition (docs/specs/database-diagram.md)
const DEFINED_ARROW: u8 = 4;

/// The version before the arrows' orders (docs/specs/layouts-without-limits.md, step 2): read with
/// every arrow over the bricks.
pub const ARROWS_VERSION_BEFORE_ORDERS: u32 = 11;

/// The version before the POCs' values (docs/specs/figma-like-pocs.md): read with every one 0.
pub const ARROWS_VERSION_BEFORE_POCS: u32 = 10;

/// The bytes of an arrow's POCs' values (version 11): its line width, label size and line height,
/// and its line's kind.
pub const POC_ARROW_BYTES: usize = 4;

// The line's kind's bit marking a dotted line (version 11)
const DOTTED_LINE: u8 = 1;
/// The version before the colours' column (docs/specs/free-values.md): version 10's layout without
/// it, the colour read from the style's bits 2–4.
pub const ARROWS_VERSION_BEFORE_PAINTS: u32 = 9;
/// The version before the hosts (docs/specs/free-anchors.md): version 9's layout without its two
/// columns of hosts, read with no host and nothing carried.
pub const ARROWS_VERSION_BEFORE_HOSTS: u32 = 8;
/// The version before the float64 places (docs/specs/insides.md): version 7's places and bends
/// float32, after the ids and the ends' bricks.
pub const ARROWS_VERSION_BEFORE_WIDE: u32 = 7;
/// The version before the locks: version 7's layout, its style's bit 5 always 0.
pub const ARROWS_VERSION_BEFORE_LOCKS: u32 = 6;
/// The version before the groups: version 6's layout up to the texts, read as arrows in no group.
pub const ARROWS_VERSION_BEFORE_GROUPS: u32 = 5;
/// The version before the heads' kinds: no heads column, a head's bit at each end in the flags.
pub const ARROWS_VERSION_BEFORE_HEADS: u32 = 4;
/// The version before the colours: version 4's layout, its colour bits always 0.
pub const ARROWS_VERSION_BEFORE_COLORS: u32 = 3;
pub const ARROWS_HEADER_BYTES: usize = 16;
/// One arrow's bytes across the columns, its offset and texts aside, and one bend's (version 8).
pub const ARROW_BYTES: usize = 64;
pub const BEND_BYTES: usize = 16;
// The same, in versions 5 to 7 (float32 places); version 4 had no heads column
const V7_ARROW_BYTES: usize = 48;
const V4_ARROW_BYTES: usize = 47;
const V7_BEND_BYTES: usize = 8;

/// ArrowEnd
///
/// Usage:  one end: the brick it is anchored to (its id; None for a free end), its side, its
/// place along the side (0 to 1), and its place on the board. Free anchors
/// (docs/specs/free-anchors.md): `arrow`, the arrow it sits on (its host; None, or BrickRef::None
/// in a change, for none), at `at` along the host's drawn length, its brick then none and its
/// side 0; `carried`, a free end that keeps its offset from the other end, anchored: its `x`, `y`
/// are then that offset.
#[derive(Clone, Debug, PartialEq)]
pub struct ArrowEnd<B = Option<u64>> {
    pub brick: B,
    pub side: u8,
    pub at: f64,
    pub x: f64,
    pub y: f64,
    pub arrow: B,
    pub carried: bool,
}

// The style's bits marking a locked arrow (docs/specs/lock.md), a carried start and a carried end
// (docs/specs/free-anchors.md)
const LOCKED_STYLE: u8 = 32;
const CARRIED_START_STYLE: u8 = 64;
const CARRIED_END_STYLE: u8 = 128;

/// ArrowFields
///
/// Usage:  an arrow's values: its ends, width, dash, the head at each end (HEAD_NONE to
/// HEAD_ZERO_OR_MANY), its route (ROUTE_ELBOW to ROUTE_CURVED) and bends (x then y: an elbow's
/// corners or the points a curve passes through, empty for the computed route), and its label: its text (empty for none), the text's size and its place
/// along the route (0 at the start to 1 at the end, by length); its colour, an index in
/// BRICK_COLORS for its line, heads and label; the groups holding it, from the outermost to the
/// innermost (docs/specs/groups.md).
#[derive(Clone, Debug, PartialEq)]
pub struct ArrowFields<B = Option<u64>> {
    pub start: ArrowEnd<B>,
    pub end: ArrowEnd<B>,
    pub width: u8,
    pub dashed: bool,
    pub start_head: u8,
    pub end_head: u8,
    pub route: u8,
    pub bends: Vec<f64>,
    pub text: String,
    pub text_size: u8,
    pub label_at: f64,
    pub color: u8,
    pub groups: Vec<u32>,
    /// Whether it is locked (docs/specs/lock.md): it keeps its ends and bends.
    pub locked: bool,
    /// The POCs' values (docs/specs/figma-like-pocs.md, the Storage), each 0 (false) for today's
    /// look: the line's own width in half units (1 to 24; Thin or Thick as `width` says when 0),
    /// the label's own size in board units (8 to 128), its line height in percent (100 to 200),
    /// and dots (a dashed line's: `dashed` is then true).
    pub line_width: u8,
    pub text_px: u8,
    pub line_height: u8,
    pub dotted: bool,
    /// Its place among the bricks, in their order (docs/specs/layouts-without-limits.md, step 2):
    /// drawn over the bricks of that order and under those past it; none for over them all.
    pub order: Option<u32>,
    /// Whether it is hidden, and the name it was given in the layers, empty for none
    /// (docs/specs/layers-and-modes.md).
    pub hidden: bool,
    pub name: String,
    /// A relation's definition (database.rs, docs/specs/database-diagram.md), empty for an arrow that
    /// is none.
    pub definition: String,
}

/// ArrowsError
///
/// Usage:  an arrow the snapshot cannot hold, or bytes that are not a snapshot.
#[derive(Debug, Clone, PartialEq)]
pub struct ArrowsError(pub String);

impl std::fmt::Display for ArrowsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ArrowsError {}

/// encode_arrows
///
/// Args:    ids: the arrows' ids, ascending; arrows: their fields, in the same order
/// Returns: the snapshot's bytes; an error for an id or brick over 32 bits, or too many bends
pub fn encode_arrows(ids: &[u64], arrows: &[ArrowFields]) -> Result<Vec<u8>, ArrowsError> {
    let count = ids.len();

    if arrows.len() != count {
        return Err(ArrowsError(format!(
            "{} arrows for {count} ids",
            arrows.len()
        )));
    }

    let bend_count: usize = arrows.iter().map(|arrow| arrow.bends.len() >> 1).sum();
    let text_length: usize = arrows.iter().map(|arrow| arrow.text.len()).sum();

    for arrow in arrows {
        if let Some(why) = group_rule(&arrow.groups) {
            return Err(ArrowsError(format!("No such groups: {why}")));
        }
    }

    let group_length: usize = arrows.iter().map(|arrow| arrow.groups.len()).sum();
    let groups_at =
        (ARROWS_HEADER_BYTES + count * ARROW_BYTES + 4 + bend_count * BEND_BYTES + text_length)
            .div_ceil(4)
            * 4;
    // The hosts' two columns after the groups, which end on a multiple of 4
    let hosts_at = groups_at + (count + 1 + group_length) * 4;
    // The colours' column after the hosts, padded to a multiple of 4
    let paints_at = hosts_at + count * 8;
    // The POCs' four columns after the colours (version 11)
    let pocs_at = paints_at + count.div_ceil(4) * 4;
    // The arrows with an order of their own, after the POCs' values (version 12): their count, their
    // indexes, their orders
    let orders_at = pocs_at + count * POC_ARROW_BYTES;
    let ordered: Vec<(usize, u32)> = arrows
        .iter()
        .enumerate()
        .filter_map(|(i, arrow)| arrow.order.map(|order| (i, order)))
        .collect();
    // The arrows hidden or named, after the orders (version 13)
    let layers_at = orders_at + 4 + ordered.len() * 8;
    let listed: Vec<usize> = (0..count)
        .filter(|&i| {
            arrows[i].hidden || !arrows[i].name.is_empty() || !arrows[i].definition.is_empty()
        })
        .collect();
    let names_at = layers_end(layers_at, listed.len());
    let names: usize = listed
        .iter()
        .map(|&i| arrows[i].name.len())
        .filter(|&length| length > 0)
        .map(|length| 2 + length)
        .chain(
            listed
                .iter()
                .map(|&i| arrows[i].definition.len())
                .filter(|&length| length > 0)
                .map(|length| 4 + length),
        )
        .sum();
    let mut out = vec![0u8; (names_at + names).div_ceil(4) * 4];
    out[layers_at..layers_at + 4].copy_from_slice(&(listed.len() as u32).to_le_bytes());
    let mut name_at = names_at;

    for (k, &i) in listed.iter().enumerate() {
        let index_at = layers_at + 4 + k * 4;
        let name = arrows[i].name.as_bytes();
        let definition = arrows[i].definition.as_bytes();
        out[index_at..index_at + 4].copy_from_slice(&(i as u32).to_le_bytes());
        out[layers_at + 4 + listed.len() * 4 + k] = if arrows[i].hidden { HIDDEN_ARROW } else { 0 }
            | if name.is_empty() { 0 } else { NAMED_ARROW }
            | if definition.is_empty() {
                0
            } else {
                DEFINED_ARROW
            };

        if !name.is_empty() {
            out[name_at..name_at + 2].copy_from_slice(&(name.len() as u16).to_le_bytes());
            out[name_at + 2..name_at + 2 + name.len()].copy_from_slice(name);
            name_at += 2 + name.len();
        }

        if !definition.is_empty() {
            out[name_at..name_at + 4].copy_from_slice(&(definition.len() as u32).to_le_bytes());
            out[name_at + 4..name_at + 4 + definition.len()].copy_from_slice(definition);
            name_at += 4 + definition.len();
        }
    }

    out[orders_at..orders_at + 4].copy_from_slice(&(ordered.len() as u32).to_le_bytes());

    for (k, &(i, order)) in ordered.iter().enumerate() {
        let index_at = orders_at + 4 + k * 4;
        let order_at = index_at + ordered.len() * 4;
        out[index_at..index_at + 4].copy_from_slice(&(i as u32).to_le_bytes());
        out[order_at..order_at + 4].copy_from_slice(&order.to_le_bytes());
    }

    out[0..4].copy_from_slice(ARROWS_MAGIC);
    out[4..8].copy_from_slice(&ARROWS_VERSION.to_le_bytes());
    out[8..12].copy_from_slice(&(count as u32).to_le_bytes());
    out[12..16].copy_from_slice(&(bend_count as u32).to_le_bytes());

    // The four places (f64), the bends (f64), then six columns of 4 bytes
    let place = |index: usize| ARROWS_HEADER_BYTES + index * count * 8;
    let bends_at = place(4);
    let column = |index: usize| bends_at + bend_count * BEND_BYTES + index * count * 4;
    let offsets_at = column(6);
    let counts_at = offsets_at + (count + 1) * 4;
    let flags_at = counts_at + count;
    let sizes_at = flags_at + count;
    let heads_at = sizes_at + count;
    let texts_at = heads_at + count;
    let mut bend = 0usize;
    let mut text_at = 0usize;
    let mut group_at = 0usize;
    let group_ids_at = groups_at + (count + 1) * 4;

    for (i, (id, arrow)) in ids.iter().zip(arrows).enumerate() {
        let put = |out: &mut Vec<u8>, index: usize, bytes: [u8; 4]| {
            let at = column(index) + i * 4;
            out[at..at + 4].copy_from_slice(&bytes);
        };
        put(&mut out, 0, uint32(*id)?.to_le_bytes());
        put(
            &mut out,
            1,
            uint32(arrow.start.brick.unwrap_or(0))?.to_le_bytes(),
        );
        put(
            &mut out,
            2,
            uint32(arrow.end.brick.unwrap_or(0))?.to_le_bytes(),
        );
        for (index, value) in [arrow.start.x, arrow.start.y, arrow.end.x, arrow.end.y]
            .into_iter()
            .enumerate()
        {
            let at = place(index) + i * 8;
            out[at..at + 8].copy_from_slice(&value.to_le_bytes());
        }

        put(&mut out, 3, (arrow.start.at as f32).to_le_bytes());
        put(&mut out, 4, (arrow.end.at as f32).to_le_bytes());
        put(&mut out, 5, (arrow.label_at as f32).to_le_bytes());

        let text = arrow.text.as_bytes();
        out[offsets_at + i * 4..offsets_at + i * 4 + 4]
            .copy_from_slice(&(text_at as u32).to_le_bytes());
        out[texts_at + text_at..texts_at + text_at + text.len()].copy_from_slice(text);
        text_at += text.len();
        out[offsets_at + (i + 1) * 4..offsets_at + (i + 1) * 4 + 4]
            .copy_from_slice(&(text_at as u32).to_le_bytes());
        out[groups_at + i * 4..groups_at + i * 4 + 4]
            .copy_from_slice(&(group_at as u32).to_le_bytes());

        for &id in &arrow.groups {
            let at = group_ids_at + group_at * 4;
            out[at..at + 4].copy_from_slice(&id.to_le_bytes());
            group_at += 1;
        }

        out[groups_at + (i + 1) * 4..groups_at + (i + 1) * 4 + 4]
            .copy_from_slice(&(group_at as u32).to_le_bytes());
        out[paints_at + i] = arrow.color;
        out[pocs_at + i] = arrow.line_width;
        out[pocs_at + count + i] = arrow.text_px;
        out[pocs_at + count * 2 + i] = arrow.line_height;
        out[pocs_at + count * 3 + i] = if arrow.dotted { DOTTED_LINE } else { 0 };
        out[sizes_at + i] = (arrow.text_size & 3)
            | if arrow.color < FIRST_BOARD_COLOR {
                arrow.color << 2
            } else {
                0
            }
            | if arrow.locked { LOCKED_STYLE } else { 0 }
            | if arrow.start.carried {
                CARRIED_START_STYLE
            } else {
                0
            }
            | if arrow.end.carried {
                CARRIED_END_STYLE
            } else {
                0
            };

        for (k, host) in [arrow.start.arrow, arrow.end.arrow].into_iter().enumerate() {
            let at = hosts_at + (k * count + i) * 4;
            out[at..at + 4].copy_from_slice(&uint32(host.unwrap_or(0))?.to_le_bytes());
        }
        out[heads_at + i] = (arrow.start_head & 15) | ((arrow.end_head & 15) << 4);

        let bends = arrow.bends.len() >> 1;

        if bends > MAX_BENDS {
            return Err(ArrowsError(format!(
                "More than {MAX_BENDS} bends for id {id}"
            )));
        }

        for (k, value) in arrow.bends.iter().take(bends * 2).enumerate() {
            let at = bends_at + (bend * 2 + k) * 8;
            out[at..at + 8].copy_from_slice(&value.to_le_bytes());
        }

        bend += bends;
        out[counts_at + i] = bends as u8;
        out[flags_at + i] = (arrow.start.side & 3)
            | ((arrow.end.side & 3) << 2)
            | if arrow.width == ARROW_THICK { 16 } else { 0 }
            | if arrow.dashed { 32 } else { 0 }
            | ((arrow.route & 3) << 6);
    }

    Ok(out)
}

/// decode_arrows
///
/// Args:    bytes: a snapshot of version 10 down to 3
/// Returns: its ids and arrows (before version 8, the places as float32 read back; before
/// version 9, no end hosted nor carried; before version 10, the colour from the style); an error
/// for other bytes
pub fn decode_arrows(bytes: &[u8]) -> Result<(Vec<u64>, Vec<ArrowFields>), ArrowsError> {
    if bytes.len() < ARROWS_HEADER_BYTES
        || &bytes[0..4] != ARROWS_MAGIC
        || !(ARROWS_VERSION_BEFORE_COLORS..=ARROWS_VERSION).contains(&u32_at(bytes, 4))
    {
        return Err(ArrowsError("Not an arrows snapshot of this version".into()));
    }

    let version = u32_at(bytes, 4);
    let wide = version > ARROWS_VERSION_BEFORE_WIDE;
    let with_heads = version >= ARROWS_VERSION_BEFORE_GROUPS;
    let grouped = version >= ARROWS_VERSION_BEFORE_LOCKS;
    let hosted = version > ARROWS_VERSION_BEFORE_HOSTS;
    let painted = version > ARROWS_VERSION_BEFORE_PAINTS;
    let pocked = version > ARROWS_VERSION_BEFORE_POCS;
    let ranked = version > ARROWS_VERSION_BEFORE_ORDERS;
    let count = u32_at(bytes, 8) as usize;
    let bend_count = u32_at(bytes, 12) as usize;
    let (arrow_bytes, bend_bytes) = if wide {
        (ARROW_BYTES, BEND_BYTES)
    } else if with_heads {
        (V7_ARROW_BYTES, V7_BEND_BYTES)
    } else {
        (V4_ARROW_BYTES, V7_BEND_BYTES)
    };
    let fixed = ARROWS_HEADER_BYTES + count * arrow_bytes + 4 + bend_count * bend_bytes;
    // Version 8: the four places, the bends, then six columns of 4 bytes; before, ten columns of 4
    // bytes, the places among them, and the bends after the offsets
    let columns_at = if wide {
        ARROWS_HEADER_BYTES + count * 32 + bend_count * BEND_BYTES
    } else {
        ARROWS_HEADER_BYTES
    };
    let offsets_at = columns_at + if wide { 6 } else { 10 } * count * 4;

    if bytes.len() < fixed {
        return Err(ArrowsError("An arrows snapshot of the wrong length".into()));
    }

    let text_length = u32_at(bytes, offsets_at + count * 4) as usize;

    let groups_at = (fixed + text_length).div_ceil(4) * 4;
    let hosts_at = if grouped {
        if bytes.len() < groups_at + (count + 1) * 4 {
            return Err(ArrowsError("An arrows snapshot of the wrong length".into()));
        }

        groups_at + (count + 1 + u32_at(bytes, groups_at + count * 4) as usize) * 4
    } else {
        fixed + text_length
    };
    let paints_at = hosts_at + count * 8;
    let pocs_at = paints_at + count.div_ceil(4) * 4;
    let orders_at = pocs_at + count * POC_ARROW_BYTES;

    if ranked && bytes.len() < orders_at + 4 {
        return Err(ArrowsError("An arrows snapshot of the wrong length".into()));
    }

    let ordered = if ranked {
        u32_at(bytes, orders_at) as usize
    } else {
        0
    };
    let layered = version > ARROWS_VERSION_BEFORE_LAYERS;
    let layers_at = orders_at + 4 + ordered * 8;
    let layers = if layered {
        layers_of(bytes, layers_at)?
    } else {
        Layers::default()
    };
    let length = if layered {
        layers.end
    } else if ranked {
        layers_at
    } else if pocked {
        orders_at
    } else if painted {
        pocs_at
    } else if hosted {
        paints_at
    } else {
        hosts_at
    };

    if bytes.len() != length {
        return Err(ArrowsError("An arrows snapshot of the wrong length".into()));
    }

    // A column of 4 bytes by its index in versions 3 to 7 (version 8 has the same order from the
    // ids, the places taken out)
    let column = |index: usize, i: usize| {
        let index = if wide && index >= 7 { index - 4 } else { index };
        columns_at + index * count * 4 + i * 4
    };
    let f32_at = |at: usize| {
        f64::from(f32::from_le_bytes(
            bytes[at..at + 4].try_into().unwrap_or([0; 4]),
        ))
    };
    let f64_at = |at: usize| f64::from_le_bytes(bytes[at..at + 8].try_into().unwrap_or([0; 8]));
    // A place: x0, y0, x1, y1 by index 0 to 3
    let place = |index: usize, i: usize| {
        if wide {
            f64_at(ARROWS_HEADER_BYTES + index * count * 8 + i * 8)
        } else {
            f32_at(column(3 + index, i))
        }
    };
    let bends_at = if wide {
        ARROWS_HEADER_BYTES + count * 32
    } else {
        offsets_at + (count + 1) * 4
    };
    let bend_at = |k: usize| {
        if wide {
            f64_at(bends_at + k * 8)
        } else {
            f32_at(bends_at + k * 4)
        }
    };
    let counts_at = if wide {
        offsets_at + (count + 1) * 4
    } else {
        bends_at + bend_count * V7_BEND_BYTES
    };
    let flags_at = counts_at + count;
    let sizes_at = flags_at + count;
    let heads_at = sizes_at + count;
    let texts_at = if with_heads {
        heads_at + count
    } else {
        heads_at
    };
    let mut ids = Vec::with_capacity(count);
    let mut arrows = Vec::with_capacity(count);
    let mut bend = 0usize;
    let brick = |value: u32| {
        if value == 0 {
            None
        } else {
            Some(u64::from(value))
        }
    };
    // The POCs' column k's value of arrow i; 0 before version 11
    let poc = |k: usize, i: usize| {
        if pocked {
            bytes[pocs_at + k * count + i]
        } else {
            0
        }
    };
    // The host of the start (k 0) or the end (k 1); none before version 9
    let host = |k: usize, i: usize| {
        if hosted {
            brick(u32_at(bytes, hosts_at + (k * count + i) * 4))
        } else {
            None
        }
    };

    for i in 0..count {
        ids.push(u64::from(u32_at(bytes, column(0, i))));
        let flags = bytes[flags_at + i];
        let bends = usize::from(bytes[counts_at + i]);
        let from = u32_at(bytes, offsets_at + i * 4) as usize;
        let to = u32_at(bytes, offsets_at + (i + 1) * 4) as usize;

        if from > to || to > text_length {
            return Err(ArrowsError(
                "An arrows snapshot whose texts do not add up".into(),
            ));
        }

        let text = std::str::from_utf8(&bytes[texts_at + from..texts_at + to])
            .map_err(|_| ArrowsError("An arrow's text that is not UTF-8".into()))?;
        // Before version 5, the flags' bits 6–7 are a head at each end, an Arrow, on an elbow
        let (start_head, end_head, route) = if with_heads {
            let heads = bytes[heads_at + i];
            (heads & 15, heads >> 4, (flags >> 6) & 3)
        } else {
            let arrow_if = |bit: u8| {
                if flags & bit != 0 {
                    HEAD_ARROW
                } else {
                    HEAD_NONE
                }
            };
            (arrow_if(64), arrow_if(128), ROUTE_ELBOW)
        };
        arrows.push(ArrowFields {
            start: ArrowEnd {
                brick: brick(u32_at(bytes, column(1, i))),
                side: flags & 3,
                at: f32_at(column(7, i)),
                x: place(0, i),
                y: place(1, i),
                arrow: host(0, i),
                carried: bytes[sizes_at + i] & CARRIED_START_STYLE != 0,
            },
            end: ArrowEnd {
                brick: brick(u32_at(bytes, column(2, i))),
                side: (flags >> 2) & 3,
                at: f32_at(column(8, i)),
                x: place(2, i),
                y: place(3, i),
                arrow: host(1, i),
                carried: bytes[sizes_at + i] & CARRIED_END_STYLE != 0,
            },
            width: if flags & 16 != 0 {
                ARROW_THICK
            } else {
                ARROW_THIN
            },
            dashed: flags & 32 != 0,
            start_head,
            end_head,
            route,
            bends: (0..bends * 2).map(|k| bend_at(bend * 2 + k)).collect(),
            text: text.to_owned(),
            text_size: bytes[sizes_at + i] & 3,
            label_at: f32_at(column(9, i)),
            color: if painted {
                bytes[paints_at + i]
            } else {
                (bytes[sizes_at + i] >> 2) & 7
            },
            locked: bytes[sizes_at + i] & LOCKED_STYLE != 0,
            line_width: poc(0, i),
            text_px: poc(1, i),
            line_height: poc(2, i),
            dotted: poc(3, i) & DOTTED_LINE != 0,
            order: None,
            hidden: false,
            name: String::new(),
            definition: String::new(),
            groups: if grouped {
                let from = u32_at(bytes, groups_at + i * 4) as usize;
                let to = u32_at(bytes, groups_at + (i + 1) * 4) as usize;
                let at = groups_at + (count + 1) * 4;

                if from > to || at + to * 4 > bytes.len() {
                    return Err(ArrowsError(
                        "An arrows snapshot whose groups do not add up".into(),
                    ));
                }

                (from..to).map(|k| u32_at(bytes, at + k * 4)).collect()
            } else {
                Vec::new()
            },
        });
        bend += bends;
    }

    for k in 0..ordered {
        let i = u32_at(bytes, orders_at + 4 + k * 4) as usize;
        let Some(arrow) = arrows.get_mut(i) else {
            return Err(ArrowsError(
                "An arrows snapshot whose orders name no arrow".into(),
            ));
        };
        arrow.order = Some(u32_at(bytes, orders_at + 4 + (ordered + k) * 4));
    }

    for (i, hidden, name, definition) in layers.arrows {
        let Some(arrow) = arrows.get_mut(i) else {
            return Err(ArrowsError(
                "An arrows snapshot whose names are of no arrow".into(),
            ));
        };
        (arrow.hidden, arrow.name, arrow.definition) = (hidden, name, definition);
    }

    Ok((ids, arrows))
}

// Where the names of the arrows hidden or named start: their count, their indexes, their flags, to a
// multiple of 4
fn layers_end(layers_at: usize, layers: usize) -> usize {
    (layers_at + 4 + layers * 5).div_ceil(4) * 4
}

// The arrows hidden, named or defined as a snapshot lists them: each one's index, whether it is
// hidden, its name, its definition; and where the list ends
#[derive(Default)]
struct Layers {
    arrows: Vec<(usize, bool, String, String)>,
    end: usize,
}

fn layers_of(bytes: &[u8], at: usize) -> Result<Layers, ArrowsError> {
    let short = || ArrowsError("An arrows snapshot of the wrong length".into());

    if bytes.len() < at + 4 {
        return Err(short());
    }

    let count = u32_at(bytes, at) as usize;
    let mut name_at = layers_end(at, count);

    if bytes.len() < name_at {
        return Err(short());
    }

    let mut arrows = Vec::with_capacity(count);

    for k in 0..count {
        let flags = bytes[at + 4 + count * 4 + k];
        let name = if flags & NAMED_ARROW == 0 {
            String::new()
        } else {
            let name = bytes
                .get(name_at..name_at + 2)
                .map(|size| usize::from(u16::from_le_bytes([size[0], size[1]])))
                .and_then(|size| bytes.get(name_at + 2..name_at + 2 + size))
                .ok_or_else(short)?;
            name_at += 2 + name.len();
            String::from_utf8(name.to_vec())
                .map_err(|_| ArrowsError("An arrow's name that is not UTF-8".into()))?
        };
        let definition = if flags & DEFINED_ARROW == 0 {
            String::new()
        } else {
            let from = name_at + 4;
            let definition = (bytes.len() >= from)
                .then(|| u32_at(bytes, name_at) as usize)
                .and_then(|size| bytes.get(from..from.checked_add(size)?))
                .ok_or_else(short)?;
            name_at = from + definition.len();
            String::from_utf8(definition.to_vec())
                .map_err(|_| ArrowsError("A relation's definition that is not UTF-8".into()))?
        };
        arrows.push((
            u32_at(bytes, at + 4 + k * 4) as usize,
            flags & HIDDEN_ARROW != 0,
            name,
            definition,
        ));
    }

    Ok(Layers {
        arrows,
        end: name_at.div_ceil(4) * 4,
    })
}

// The first byte of a bends' blob of float64 pairs: such a blob is one byte longer than a
// multiple of 8, where one of float32 pairs, written before the insides, is a multiple of 8
const WIDE_BENDS: u8 = 8;

/// bends_to_blob, bends_from_blob
///
/// Usage:  an arrow's bends as SQLite stores them: WIDE_BENDS then float64 pairs, little-endian,
/// so a bend of an inside's region, past 2^30, keeps its 1/32 step (docs/specs/insides.md); empty
/// for none. A blob of float32 pairs, as they were written before, is still read.
pub fn bends_to_blob(bends: &[f64]) -> Vec<u8> {
    if bends.is_empty() {
        return Vec::new();
    }

    std::iter::once(WIDE_BENDS)
        .chain(bends.iter().flat_map(|&v| v.to_le_bytes()))
        .collect()
}

pub fn bends_from_blob(blob: &[u8]) -> Vec<f64> {
    if blob.len() % 8 == 1 && blob[0] == WIDE_BENDS {
        return blob[1..]
            .as_chunks::<8>()
            .0
            .iter()
            .map(|b| f64::from_le_bytes(*b))
            .collect();
    }

    blob.as_chunks::<4>()
        .0
        .iter()
        .map(|b| f64::from(f32::from_le_bytes([b[0], b[1], b[2], b[3]])))
        .collect()
}

fn uint32(value: u64) -> Result<u32, ArrowsError> {
    u32::try_from(value).map_err(|_| ArrowsError(format!("Not a 32-bit id: {value}")))
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn arrow(bends: Vec<f64>) -> ArrowFields {
        ArrowFields {
            start: ArrowEnd {
                brick: Some(4),
                side: SIDE_E,
                at: 0.5,
                x: 10.5,
                y: -3.0,
                arrow: None,
                carried: false,
            },
            end: ArrowEnd {
                brick: None,
                side: SIDE_W,
                at: 0.25,
                x: 400.0,
                y: 20.0,
                arrow: None,
                carried: false,
            },
            width: ARROW_THICK,
            dashed: true,
            start_head: HEAD_ONE,
            end_head: HEAD_ZERO_OR_MANY,
            route: ROUTE_CURVED,
            bends,
            text: "Requête".into(),
            text_size: 2,
            label_at: 0.25,
            color: 5,
            groups: vec![12, 7],
            locked: true,
            line_width: 0,
            text_px: 0,
            line_height: 0,
            dotted: false,
            order: None,
            hidden: false,
            name: String::new(),
            definition: String::new(),
        }
    }

    #[test]
    fn encodes_and_decodes_a_snapshot() {
        let mut hosted = arrow(vec![100.0, -3.0, 100.0, 20.0]);
        hosted.start = ArrowEnd {
            brick: None,
            side: SIDE_N,
            at: 0.25,
            x: 10.5,
            y: -3.0,
            arrow: Some(1),
            carried: false,
        };
        hosted.end.carried = true;
        let arrows = vec![arrow(vec![]), hosted];
        let bytes = encode_arrows(&[1, 7], &arrows).unwrap();
        // The groups on the next multiple of 4: three offsets, then two groups an arrow; then
        // the hosts, two columns of two; then the colours, two bytes padded to 4; then the POCs'
        // four columns of a byte an arrow; then the count of those with a place in the order,
        // and of those hidden or named
        let texts_end = 16 + 2 * 64 + 4 + 2 * 16 + 2 * "Requête".len();
        assert_eq!(
            bytes.len(),
            texts_end.div_ceil(4) * 4 + 3 * 4 + 4 * 4 + 2 * 8 + 4 + 2 * POC_ARROW_BYTES + 8
        );
        assert_eq!(decode_arrows(&bytes).unwrap(), (vec![1, 7], arrows));
    }

    #[test]
    fn keeps_a_board_colour_and_reads_version_9_from_the_style() {
        let mut painted = arrow(vec![]);
        painted.color = 200;
        let bytes = encode_arrows(&[1], std::slice::from_ref(&painted)).unwrap();
        assert_eq!(decode_arrows(&bytes).unwrap().1[0].color, 200);

        // Version 9: no colours' column, the theme's colour in the style
        let themed = arrow(vec![]);
        let mut old = encode_arrows(&[1], std::slice::from_ref(&themed)).unwrap();
        old.truncate(old.len() - POC_ARROW_BYTES - 4 - 8);
        old[4..8].copy_from_slice(&9u32.to_le_bytes());
        assert_eq!(decode_arrows(&old).unwrap(), (vec![1], vec![themed]));
    }

    #[test]
    fn keeps_an_arrows_order_and_reads_version_11_over_every_brick() {
        let mut ranked = arrow(vec![]);
        ranked.order = Some(0);
        let arrows = vec![arrow(vec![]), ranked];
        let bytes = encode_arrows(&[1, 2], &arrows).unwrap();
        assert_eq!(decode_arrows(&bytes).unwrap().1, arrows);

        let plain = vec![arrow(vec![])];
        let mut old = encode_arrows(&[1], &plain).unwrap();
        old.truncate(old.len() - 8);
        old[4..8].copy_from_slice(&ARROWS_VERSION_BEFORE_ORDERS.to_le_bytes());
        assert_eq!(decode_arrows(&old).unwrap(), (vec![1], plain));
    }

    #[test]
    fn keeps_an_arrow_hidden_and_its_name_and_reads_version_12_with_neither() {
        let mut hidden = arrow(vec![]);
        hidden.hidden = true;
        let mut named = arrow(vec![]);
        named.name = "Réponse".into();
        named.order = Some(8);
        named.definition = r#"{"kind":"relation"}"#.into();
        let arrows = vec![hidden, arrow(vec![]), named];
        let bytes = encode_arrows(&[1, 2, 3], &arrows).unwrap();
        assert_eq!(bytes.len() % 4, 0);
        assert_eq!(decode_arrows(&bytes).unwrap().1, arrows);
        assert!(decode_arrows(&bytes[..bytes.len() - 4]).is_err());

        let plain = vec![arrow(vec![])];
        let mut old = encode_arrows(&[1], &plain).unwrap();
        old.truncate(old.len() - 4);
        old[4..8].copy_from_slice(&ARROWS_VERSION_BEFORE_LAYERS.to_le_bytes());
        assert_eq!(decode_arrows(&old).unwrap(), (vec![1], plain));
    }

    #[test]
    fn reads_a_version_8_snapshot_with_no_host_and_nothing_carried() {
        let arrows = vec![arrow(vec![])];
        let mut old = encode_arrows(&[1], &arrows).unwrap();
        old.truncate(old.len() - POC_ARROW_BYTES - 8 - 4 - 8);
        old[4..8].copy_from_slice(&8u32.to_le_bytes());
        assert_eq!(decode_arrows(&old).unwrap(), (vec![1], arrows));
    }

    // One arrow of no bend as version 7 laid it out: ten columns of 4 bytes, the offsets, the
    // bend counts, flags, styles and heads, the text; `groups` false cuts it back to version 5
    fn version_7(arrow: &ArrowFields, groups: bool) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(ARROWS_MAGIC);
        out.extend_from_slice(&7u32.to_le_bytes());
        out.extend_from_slice(&1u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        for value in [
            1u32,
            arrow.start.brick.unwrap_or(0) as u32,
            arrow.end.brick.unwrap_or(0) as u32,
        ] {
            out.extend_from_slice(&value.to_le_bytes());
        }
        for value in [
            arrow.start.x,
            arrow.start.y,
            arrow.end.x,
            arrow.end.y,
            arrow.start.at,
            arrow.end.at,
            arrow.label_at,
        ] {
            out.extend_from_slice(&(value as f32).to_le_bytes());
        }
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&(arrow.text.len() as u32).to_le_bytes());
        out.extend_from_slice(&[
            0,
            (arrow.start.side & 3)
                | ((arrow.end.side & 3) << 2)
                | 16
                | 32
                | ((arrow.route & 3) << 6),
            (arrow.text_size & 3) | ((arrow.color & 7) << 2) | (u8::from(arrow.locked) << 5),
            (arrow.start_head & 15) | ((arrow.end_head & 15) << 4),
        ]);
        out.extend_from_slice(arrow.text.as_bytes());

        if groups {
            out.resize(out.len().div_ceil(4) * 4, 0);
            for value in [0u32, arrow.groups.len() as u32]
                .into_iter()
                .chain(arrow.groups.iter().copied())
            {
                out.extend_from_slice(&value.to_le_bytes());
            }
        }

        out
    }

    #[test]
    fn reads_a_version_7_snapshot_widened() {
        let arrows = vec![arrow(vec![])];
        assert_eq!(
            decode_arrows(&version_7(&arrows[0], true)).unwrap(),
            (vec![1], arrows)
        );
    }

    #[test]
    fn keeps_the_places_of_an_arrow_in_an_inside_to_the_step() {
        let far = 1_073_741_824.0 + 2_097_152.0;
        let mut inside = arrow(vec![far + 7.03125, far + 9.0]);
        inside.start.x = far + 0.03125;
        inside.end.y = far - 0.5;
        let bytes = encode_arrows(&[5], std::slice::from_ref(&inside)).unwrap();
        assert_eq!(
            decode_arrows(&bytes).unwrap(),
            (vec![5], vec![inside.clone()])
        );
        assert_eq!(bends_from_blob(&bends_to_blob(&inside.bends)), inside.bends);
        // A blob of float32 pairs, as written before
        let narrow: Vec<u8> = [100.5f32, -3.0]
            .iter()
            .flat_map(|v| v.to_le_bytes())
            .collect();
        assert_eq!(bends_from_blob(&narrow), vec![100.5, -3.0]);
    }

    #[test]
    fn reads_a_version_4_snapshot_as_arrow_heads_on_an_elbow() {
        // Version 5's bytes (version 6's without the groups) without the heads column, the
        // flags' bits 6–7 a head at each end
        let bytes = version_7(&arrow(vec![]), false);
        let heads_at = 16 + 10 * 4 + 2 * 4 + 1 + 1 + 1;
        let mut old = bytes[..heads_at].to_vec();
        old.extend_from_slice(&bytes[heads_at + 1..]);
        old[4..8].copy_from_slice(&4u32.to_le_bytes());
        old[16 + 10 * 4 + 2 * 4 + 1] = (old[16 + 10 * 4 + 2 * 4 + 1] & 63) | (2 << 6);
        let (_, read) = decode_arrows(&old).unwrap();
        assert_eq!(
            (read[0].start_head, read[0].end_head, read[0].route),
            (HEAD_NONE, HEAD_ARROW, ROUTE_ELBOW)
        );
    }

    #[test]
    fn reads_a_version_5_snapshot_as_arrows_in_no_group() {
        let arrows = vec![arrow(vec![])];
        let encoded = encode_arrows(&[1], &arrows).unwrap();
        let mut old = version_7(&arrows[0], false);
        old[4..8].copy_from_slice(&5u32.to_le_bytes());
        let (_, read) = decode_arrows(&old).unwrap();
        assert!(read[0].groups.is_empty());
        assert!(decode_arrows(&encoded[..encoded.len() - 4]).is_err());
    }

    #[test]
    fn refuses_too_many_bends() {
        assert!(encode_arrows(&[1], &[arrow(vec![0.0; 34])]).is_err());
    }
}
