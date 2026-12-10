// A stroke's points (docs/specs/pencil.md, Data and API), as packages/contracts/src/board.stroke.ts
// defines them: a header of four bytes (the format, the width's index, the kind, flags at 0), then
// five bytes a point, x and y (u16, little-endian, in 1/65 535 of the brick's box) and the pen's
// pressure (u8). The server checks them, keeps them as they came, and reads them to paint the
// preview; the changes' JSON carries them as base64, hence the codec here.

/// The format of the points this module reads.
pub const STROKE_FORMAT: u8 = 1;

/// The header's bytes, and one point's.
pub const STROKE_HEADER_BYTES: usize = 4;
pub const STROKE_POINT_BYTES: usize = 5;

/// The most points a stroke holds.
pub const MAX_STROKE_POINTS: usize = 1024;

/// The widths, by index (Thin, Medium, Thick): a pen's line at full pressure, in board units.
pub const STROKE_WIDTHS: [f64; 3] = [2.0, 4.0, 8.0];

/// The kinds: a pen, or a highlighter (broad and see-through).
pub const STROKE_PEN: u8 = 0;
pub const STROKE_HIGHLIGHTER: u8 = 1;

/// How much broader a highlighter is than a pen of the same width.
pub const HIGHLIGHTER_SCALE: f64 = 3.0;

/// stroke_rule
///
/// Args:    bytes: a stroke's points, as received
/// Returns: why they are not a stroke's, or None; the same words as strokeRule's
pub fn stroke_rule(bytes: &[u8]) -> Option<String> {
    if bytes.len() < STROKE_HEADER_BYTES + STROKE_POINT_BYTES
        || bytes.len() > STROKE_HEADER_BYTES + MAX_STROKE_POINTS * STROKE_POINT_BYTES
    {
        return Some(format!("not 1 to {MAX_STROKE_POINTS} points"));
    }

    if !(bytes.len() - STROKE_HEADER_BYTES).is_multiple_of(STROKE_POINT_BYTES) {
        return Some("not whole points".into());
    }

    if bytes[0] != STROKE_FORMAT {
        return Some(format!("not points of format {STROKE_FORMAT}"));
    }

    if usize::from(bytes[1]) >= STROKE_WIDTHS.len() || bytes[2] > STROKE_HIGHLIGHTER {
        return Some("no such width or kind".into());
    }

    None
}

/// stroke_points
///
/// Args:    bytes: a stroke's points, as stroke_rule accepts them
/// Returns: its points, x and y from 0 to 1 across the box, and the line's width in board units
/// at full pressure (a highlighter's broader)
pub fn stroke_points(bytes: &[u8]) -> (Vec<(f64, f64)>, f64) {
    let width = STROKE_WIDTHS
        .get(usize::from(bytes.get(1).copied().unwrap_or(1)))
        .copied()
        .unwrap_or(STROKE_WIDTHS[1]);
    let scale = if bytes.get(2) == Some(&STROKE_HIGHLIGHTER) {
        HIGHLIGHTER_SCALE
    } else {
        1.0
    };
    let points = bytes
        .get(STROKE_HEADER_BYTES..)
        .unwrap_or_default()
        .as_chunks::<STROKE_POINT_BYTES>()
        .0
        .iter()
        .map(|point| {
            (
                f64::from(u16::from_le_bytes([point[0], point[1]])) / 65_535.0,
                f64::from(u16::from_le_bytes([point[2], point[3]])) / 65_535.0,
            )
        })
        .collect();

    (points, width * scale)
}

const BASE64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// to_base64
///
/// Args:    bytes
/// Returns: them in standard base64, padded, as toBase64 writes them
pub fn to_base64(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);

    for group in bytes.chunks(3) {
        let triple = (u32::from(group[0]) << 16)
            | (u32::from(*group.get(1).unwrap_or(&0)) << 8)
            | u32::from(*group.get(2).unwrap_or(&0));

        for k in 0..4 {
            out.push(if k <= group.len() {
                char::from(BASE64[((triple >> (18 - 6 * k)) & 63) as usize])
            } else {
                '='
            });
        }
    }

    out
}

/// from_base64
///
/// Args:    text: standard base64, padded
/// Returns: its bytes, or None for a text that is not base64 (the same as fromBase64 refuses)
pub fn from_base64(text: &str) -> Option<Vec<u8>> {
    let bytes = text.as_bytes();

    if !bytes.len().is_multiple_of(4) {
        return None;
    }

    let padding = bytes.iter().rev().take(2).filter(|&&c| c == b'=').count();
    let padding = if padding == 1 && bytes.last() != Some(&b'=') {
        0
    } else {
        padding
    };
    let mut out = Vec::with_capacity(bytes.len() / 4 * 3);

    for (index, group) in bytes.chunks(4).enumerate() {
        let last = (index + 1) * 4 == bytes.len();
        let mut triple = 0u32;

        for (k, &c) in group.iter().enumerate() {
            let value = match c {
                b'A'..=b'Z' => c - b'A',
                b'a'..=b'z' => c - b'a' + 26,
                b'0'..=b'9' => c - b'0' + 52,
                b'+' => 62,
                b'/' => 63,
                b'=' if last && k >= 4 - padding => 0,
                _ => return None,
            };
            triple = (triple << 6) | u32::from(value);
        }

        let keep = if last { 3 - padding } else { 3 };
        out.extend_from_slice(&triple.to_be_bytes()[1..1 + keep]);
    }

    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_goes_there_and_back() {
        for bytes in [&b""[..], b"a", b"ab", b"abc", b"\x01\x02\x00\xff\x10"] {
            assert_eq!(from_base64(&to_base64(bytes)).as_deref(), Some(bytes));
        }

        assert_eq!(to_base64(b"ab"), "YWI=");
        assert_eq!(from_base64("AQ"), None);
        assert_eq!(from_base64("A=QA"), None);
    }

    #[test]
    fn checks_a_stroke() {
        let mut bytes = vec![1, 2, 1, 0, 0, 0, 255, 255, 128];
        assert_eq!(stroke_rule(&bytes), None);
        let (points, width) = stroke_points(&bytes);
        assert_eq!(points, vec![(0.0, 1.0)]);
        assert_eq!(width, 24.0);
        bytes[1] = 3;
        assert!(stroke_rule(&bytes).is_some());
        assert!(stroke_rule(&bytes[..8]).is_some());
    }
}
