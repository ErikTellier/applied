// What a layout says past the 32 bits of its packed number (docs/specs/layouts-without-limits.md,
// step 4), as packages/contracts/src/board.layout-more.ts defines it: paddings by side, a gap
// between the lines, wrapping, where the children are packed, a grid's columns one by one, and what
// a child asks of the layout it is in (its own alignment, its least and largest sides, the columns
// and rows it takes).
//
// A brick holds it as a short text, empty for every brick of before: words in a fixed order, each a
// key and its value ("pad:24,24,12,24 wrap:1 tracks:240,s,h"). The shared fixtures
// (packages/contracts/fixtures/layouts.json) hold both sides to the same reading.

use crate::brick::MAX_BRICK_SIDE;

/// The largest gap or padding, in board units.
pub const MAX_SPACING: u32 = 2_000;

/// The most columns a grid may have, or a child take.
pub const MAX_GRID_COLUMNS: u32 = 100;

/// Where the children are packed along the layout when there is room left: 0 is the start.
pub const JUSTIFY_START: u32 = 0;
pub const JUSTIFY_MIDDLE: u32 = 1;
pub const JUSTIFY_END: u32 = 2;
pub const JUSTIFY_BETWEEN: u32 = 3;

/// A child's own alignment across its layout: 0 as the frame says, then the frame's values. Fill
/// goes with a sizing of Fill on that side, which alone stretches the child; it says it was chosen.
pub const ALIGN_FRAME: u32 = 0;
pub const ALIGN_START: u32 = 1;
pub const ALIGN_MIDDLE: u32 = 2;
pub const ALIGN_END: u32 = 3;
pub const ALIGN_FILL: u32 = 4;

// The largest side, as the whole numbers the text holds
const MOST_SIDE: u32 = MAX_BRICK_SIDE as u32;

/// Track
///
/// Usage:  the width of a grid's column: an equal part of what the others leave, its widest child's,
/// or its own in board units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Track {
    Shared,
    Hug,
    Fixed(u32),
}

/// LayoutMore
///
/// Usage:  the settings read from the text, each none when it is not set: a frame's gap and columns
/// past what its packed layout holds, the gap between its lines, its paddings (top, right, bottom,
/// left), whether it wraps, where its children are packed, its columns' widths (those not listed are
/// shared); a child's alignment, the columns and rows it takes (from 2); the least and largest sides
/// of either.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LayoutMore {
    pub gap: Option<u32>,
    pub line_gap: Option<u32>,
    pub padding: Option<[u32; 4]>,
    pub wrap: bool,
    pub justify: Option<u32>,
    pub columns: Option<u32>,
    pub tracks: Vec<Track>,
    pub align: Option<u32>,
    pub min_width: Option<u32>,
    pub max_width: Option<u32>,
    pub min_height: Option<u32>,
    pub max_height: Option<u32>,
    pub span_columns: Option<u32>,
    pub span_rows: Option<u32>,
}

// The numbers' keys in the order they are written, each with the range of its value
const NUMBERS: [(&str, u32, u32); 11] = [
    ("gap", 0, MAX_SPACING),
    ("lines", 0, MAX_SPACING),
    ("justify", JUSTIFY_MIDDLE, JUSTIFY_BETWEEN),
    ("cols", 1, MAX_GRID_COLUMNS),
    ("align", ALIGN_START, ALIGN_FILL),
    ("minw", 1, MOST_SIDE),
    ("maxw", 1, MOST_SIDE),
    ("minh", 1, MOST_SIDE),
    ("maxh", 1, MOST_SIDE),
    ("spanc", 2, MAX_GRID_COLUMNS),
    ("spanr", 2, MAX_GRID_COLUMNS),
];

impl LayoutMore {
    // The numbers, in NUMBERS' order
    fn numbers(&self) -> [Option<u32>; 11] {
        [
            self.gap,
            self.line_gap,
            self.justify,
            self.columns,
            self.align,
            self.min_width,
            self.max_width,
            self.min_height,
            self.max_height,
            self.span_columns,
            self.span_rows,
        ]
    }

    fn number_mut(&mut self, at: usize) -> &mut Option<u32> {
        match at {
            0 => &mut self.gap,
            1 => &mut self.line_gap,
            2 => &mut self.justify,
            3 => &mut self.columns,
            4 => &mut self.align,
            5 => &mut self.min_width,
            6 => &mut self.max_width,
            7 => &mut self.min_height,
            8 => &mut self.max_height,
            9 => &mut self.span_columns,
            _ => &mut self.span_rows,
        }
    }

    /// bound_width, bound_height
    ///
    /// Args:    value: a side, in board units
    /// Returns: the side within the least and the largest the brick may have along that axis, the
    /// least winning over a smaller largest
    pub fn bound_width(&self, value: f64) -> f64 {
        bounded(value, self.min_width, self.max_width)
    }

    pub fn bound_height(&self, value: f64) -> f64 {
        bounded(value, self.min_height, self.max_height)
    }
}

fn bounded(value: f64, least: Option<u32>, most: Option<u32>) -> f64 {
    let held = most.map_or(value, |most| value.min(f64::from(most)));
    least.map_or(held, |least| held.max(f64::from(least)))
}

/// format_more
///
/// Args:    more: settings, each within its range
/// Returns: the text a brick holds for them, "" for none: the paddings, the wrapping and the
/// columns' widths first, then the numbers in their fixed order; trailing shared columns, and a
/// value that says nothing (a start, a span of 1), are left out
pub fn format_more(more: &LayoutMore) -> String {
    let mut words: Vec<String> = Vec::new();

    if let Some(sides) = more.padding {
        let sides: Vec<String> = sides.iter().map(u32::to_string).collect();
        words.push(format!("pad:{}", sides.join(",")));
    }

    if more.wrap {
        words.push("wrap:1".into());
    }

    if let Some(last) = more
        .tracks
        .iter()
        .rposition(|track| *track != Track::Shared)
    {
        let widths: Vec<String> = more.tracks[..=last]
            .iter()
            .map(|track| match track {
                Track::Shared => "s".into(),
                Track::Hug => "h".into(),
                Track::Fixed(width) => width.to_string(),
            })
            .collect();
        words.push(format!("tracks:{}", widths.join(",")));
    }

    for ((key, least, _), value) in NUMBERS.iter().zip(more.numbers()) {
        if let Some(value) = value.filter(|value| value >= least) {
            words.push(format!("{key}:{value}"));
        }
    }

    words.join(" ")
}

// A whole number within a range
fn whole(text: &str, least: u32, most: u32) -> Option<u32> {
    let digits = (1..=5).contains(&text.len()) && text.bytes().all(|byte| byte.is_ascii_digit());

    digits
        .then(|| text.parse().ok())
        .flatten()
        .filter(|value| (least..=most).contains(value))
}

// The text's settings, none when a word of it is unknown or out of its range
fn read(text: &str) -> Option<LayoutMore> {
    let mut more = LayoutMore::default();

    if text.is_empty() {
        return Some(more);
    }

    for word in text.split(' ') {
        let (key, value) = word.split_once(':')?;

        match key {
            "wrap" if value == "1" => more.wrap = true,
            "pad" => {
                let sides: Option<Vec<u32>> = value
                    .split(',')
                    .map(|side| whole(side, 0, MAX_SPACING))
                    .collect();
                more.padding = Some(sides?.try_into().ok()?);
            }
            "tracks" => {
                let tracks: Option<Vec<Track>> = value
                    .split(',')
                    .map(|track| match track {
                        "s" => Some(Track::Shared),
                        "h" => Some(Track::Hug),
                        width => whole(width, 1, MOST_SIDE).map(Track::Fixed),
                    })
                    .collect();
                more.tracks = tracks.filter(|tracks| tracks.len() <= MAX_GRID_COLUMNS as usize)?;
            }
            _ => {
                let at = NUMBERS.iter().position(|(name, _, _)| *name == key)?;
                let (_, least, most) = NUMBERS[at];
                *more.number_mut(at) = Some(whole(value, least, most)?);
            }
        }
    }

    Some(more)
}

/// parse_more
///
/// Args:    text: a brick's, "" for none
/// Returns: its settings, none of them for a text is_layout_more refuses
pub fn parse_more(text: &str) -> LayoutMore {
    read(text).unwrap_or_default()
}

/// is_layout_more
///
/// Args:    text: any
/// Returns: whether it is a text of settings as format_more writes them: each known, within its
/// range, once and in order
pub fn is_layout_more(text: &str) -> bool {
    read(text).is_some_and(|more| format_more(&more) == text)
}
