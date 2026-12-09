// The arrow (docs/specs/arrows.md, arrow-shaping.md, arrow-text.md) and its snapshot as the
// server bakes it, byte for byte as packages/contracts/src/board.arrow.ts encodes version 4: a
// header of 16 bytes ("ARW1", the version, the count, the bends of them all), then the ids, the
// ends' bricks (u32, 0 when free), x0, y0, x1, y1, at0, at1 and the labels' places (f32), the
// texts' offsets (u32, count + 1), every arrow's bends (f32 x, y), each arrow's number of bends
// (u8), the flags (u8: sides, thick, dashed, heads) and the styles (u8: the text's size in bits
// 0–1, the colour in bits 2–4, docs/specs/diamond-and-colours.md), then the texts as one block of
// UTF-8. Version 3, the same layout with no colour, is read as arrows in Ink.

/// The sides of a brick, by value: top, right, bottom, left.
pub const SIDE_N: u8 = 0;
pub const SIDE_E: u8 = 1;
pub const SIDE_S: u8 = 2;
pub const SIDE_W: u8 = 3;

/// The heads, as bits.
pub const HEAD_START: u8 = 1;
pub const HEAD_END: u8 = 2;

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
pub const ARROWS_VERSION: u32 = 4;
/// The version before the colours: the same layout, its colour bits always 0.
pub const ARROWS_VERSION_BEFORE_COLORS: u32 = 3;
pub const ARROWS_HEADER_BYTES: usize = 16;
pub const ARROW_BYTES: usize = 47;
pub const BEND_BYTES: usize = 8;

/// ArrowEnd
///
/// Usage:  one end: the brick it is anchored to (its id; None for a free end), its side, its
/// place along the side (0 to 1), and its place on the board.
#[derive(Clone, Debug, PartialEq)]
pub struct ArrowEnd<B = Option<u64>> {
    pub brick: B,
    pub side: u8,
    pub at: f64,
    pub x: f64,
    pub y: f64,
}

/// ArrowFields
///
/// Usage:  an arrow's values: its ends, width, dash, heads and bends (x then y, empty for the
/// computed route), and its label: its text (empty for none), the text's size and its place
/// along the route (0 at the start to 1 at the end, by length); its colour, an index in
/// BRICK_COLORS for its line, heads and label.
#[derive(Clone, Debug, PartialEq)]
pub struct ArrowFields<B = Option<u64>> {
    pub start: ArrowEnd<B>,
    pub end: ArrowEnd<B>,
    pub width: u8,
    pub dashed: bool,
    pub heads: u8,
    pub bends: Vec<f64>,
    pub text: String,
    pub text_size: u8,
    pub label_at: f64,
    pub color: u8,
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
    let mut out =
        vec![
            0u8;
            ARROWS_HEADER_BYTES + count * ARROW_BYTES + 4 + bend_count * BEND_BYTES + text_length
        ];
    out[0..4].copy_from_slice(ARROWS_MAGIC);
    out[4..8].copy_from_slice(&ARROWS_VERSION.to_le_bytes());
    out[8..12].copy_from_slice(&(count as u32).to_le_bytes());
    out[12..16].copy_from_slice(&(bend_count as u32).to_le_bytes());

    let column = |index: usize| ARROWS_HEADER_BYTES + index * count * 4;
    let offsets_at = column(10);
    let bends_at = offsets_at + (count + 1) * 4;
    let counts_at = bends_at + bend_count * BEND_BYTES;
    let flags_at = counts_at + count;
    let sizes_at = flags_at + count;
    let texts_at = sizes_at + count;
    let mut bend = 0usize;
    let mut text_at = 0usize;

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
        put(&mut out, 3, (arrow.start.x as f32).to_le_bytes());
        put(&mut out, 4, (arrow.start.y as f32).to_le_bytes());
        put(&mut out, 5, (arrow.end.x as f32).to_le_bytes());
        put(&mut out, 6, (arrow.end.y as f32).to_le_bytes());
        put(&mut out, 7, (arrow.start.at as f32).to_le_bytes());
        put(&mut out, 8, (arrow.end.at as f32).to_le_bytes());
        put(&mut out, 9, (arrow.label_at as f32).to_le_bytes());

        let text = arrow.text.as_bytes();
        out[offsets_at + i * 4..offsets_at + i * 4 + 4]
            .copy_from_slice(&(text_at as u32).to_le_bytes());
        out[texts_at + text_at..texts_at + text_at + text.len()].copy_from_slice(text);
        text_at += text.len();
        out[offsets_at + (i + 1) * 4..offsets_at + (i + 1) * 4 + 4]
            .copy_from_slice(&(text_at as u32).to_le_bytes());
        out[sizes_at + i] = (arrow.text_size & 3) | ((arrow.color & 7) << 2);

        let bends = arrow.bends.len() >> 1;

        if bends > MAX_BENDS {
            return Err(ArrowsError(format!(
                "More than {MAX_BENDS} bends for id {id}"
            )));
        }

        for (k, value) in arrow.bends.iter().take(bends * 2).enumerate() {
            let at = bends_at + (bend * 2 + k) * 4;
            out[at..at + 4].copy_from_slice(&(*value as f32).to_le_bytes());
        }

        bend += bends;
        out[counts_at + i] = bends as u8;
        out[flags_at + i] = (arrow.start.side & 3)
            | ((arrow.end.side & 3) << 2)
            | if arrow.width == ARROW_THICK { 16 } else { 0 }
            | if arrow.dashed { 32 } else { 0 }
            | ((arrow.heads & 3) << 6);
    }

    Ok(out)
}

/// decode_arrows
///
/// Args:    bytes: a snapshot of version 4 or 3
/// Returns: its ids and arrows (the places as float32 read back); an error for other bytes
pub fn decode_arrows(bytes: &[u8]) -> Result<(Vec<u64>, Vec<ArrowFields>), ArrowsError> {
    if bytes.len() < ARROWS_HEADER_BYTES
        || &bytes[0..4] != ARROWS_MAGIC
        || (u32_at(bytes, 4) != ARROWS_VERSION && u32_at(bytes, 4) != ARROWS_VERSION_BEFORE_COLORS)
    {
        return Err(ArrowsError("Not an arrows snapshot of this version".into()));
    }

    let count = u32_at(bytes, 8) as usize;
    let bend_count = u32_at(bytes, 12) as usize;
    let fixed = ARROWS_HEADER_BYTES + count * ARROW_BYTES + 4 + bend_count * BEND_BYTES;
    let offsets_at = ARROWS_HEADER_BYTES + 10 * count * 4;

    if bytes.len() < fixed {
        return Err(ArrowsError("An arrows snapshot of the wrong length".into()));
    }

    let text_length = u32_at(bytes, offsets_at + count * 4) as usize;

    if bytes.len() != fixed + text_length {
        return Err(ArrowsError("An arrows snapshot of the wrong length".into()));
    }

    let column = |index: usize, i: usize| ARROWS_HEADER_BYTES + index * count * 4 + i * 4;
    let f32_at = |at: usize| {
        f64::from(f32::from_le_bytes(
            bytes[at..at + 4].try_into().unwrap_or([0; 4]),
        ))
    };
    let bends_at = offsets_at + (count + 1) * 4;
    let counts_at = bends_at + bend_count * BEND_BYTES;
    let flags_at = counts_at + count;
    let sizes_at = flags_at + count;
    let texts_at = sizes_at + count;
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
        arrows.push(ArrowFields {
            start: ArrowEnd {
                brick: brick(u32_at(bytes, column(1, i))),
                side: flags & 3,
                at: f32_at(column(7, i)),
                x: f32_at(column(3, i)),
                y: f32_at(column(4, i)),
            },
            end: ArrowEnd {
                brick: brick(u32_at(bytes, column(2, i))),
                side: (flags >> 2) & 3,
                at: f32_at(column(8, i)),
                x: f32_at(column(5, i)),
                y: f32_at(column(6, i)),
            },
            width: if flags & 16 != 0 {
                ARROW_THICK
            } else {
                ARROW_THIN
            },
            dashed: flags & 32 != 0,
            heads: (flags >> 6) & 3,
            bends: (0..bends * 2)
                .map(|k| f32_at(bends_at + (bend * 2 + k) * 4))
                .collect(),
            text: text.to_owned(),
            text_size: bytes[sizes_at + i] & 3,
            label_at: f32_at(column(9, i)),
            color: (bytes[sizes_at + i] >> 2) & 7,
        });
        bend += bends;
    }

    Ok((ids, arrows))
}

/// bends_to_blob, bends_from_blob
///
/// Usage:  an arrow's bends as SQLite stores them: float32 pairs, little-endian.
pub fn bends_to_blob(bends: &[f64]) -> Vec<u8> {
    bends
        .iter()
        .flat_map(|&v| (v as f32).to_le_bytes())
        .collect()
}

pub fn bends_from_blob(blob: &[u8]) -> Vec<f64> {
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
            },
            end: ArrowEnd {
                brick: None,
                side: SIDE_W,
                at: 0.25,
                x: 400.0,
                y: 20.0,
            },
            width: ARROW_THICK,
            dashed: true,
            heads: HEAD_END,
            bends,
            text: "Requête".into(),
            text_size: 2,
            label_at: 0.25,
            color: 5,
        }
    }

    #[test]
    fn encodes_and_decodes_a_snapshot() {
        let arrows = vec![arrow(vec![]), arrow(vec![100.0, -3.0, 100.0, 20.0])];
        let bytes = encode_arrows(&[1, 7], &arrows).unwrap();
        assert_eq!(bytes.len(), 16 + 2 * 47 + 4 + 2 * 8 + 2 * "Requête".len());
        assert_eq!(decode_arrows(&bytes).unwrap(), (vec![1, 7], arrows));
    }

    #[test]
    fn refuses_too_many_bends() {
        assert!(encode_arrows(&[1], &[arrow(vec![0.0; 34])]).is_err());
    }
}
