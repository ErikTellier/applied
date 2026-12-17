// What a layout says past the 32 bits of its packed number (docs/specs/layouts-without-limits.md,
// step 4), as packages/contracts/src/board.layout-more.ts defines it: paddings by side, a gap
// between the lines, wrapping, where the children are packed, a grid's columns one by one, and what
// a child asks of the layout it is in (its own alignment, its least and largest sides, the columns
// and rows it takes); and what a child no layout places follows when its frame is given another
// size, its pins (docs/specs/inspector-looks.md, item 18); and how a frame scrolls in Play, from
// where, and what of it stays while it does (docs/specs/variables-and-prefabs.md, items 37 and 38).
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

/// Pin
///
/// Usage:  what a child follows along an axis when its frame's side changes: its start (the left, the
/// top), its end, both (it stretches), its middle, or the frame's whole side (it is scaled with it).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Pin {
    #[default]
    Start,
    End,
    Both,
    Centre,
    Scaled,
}

impl Pin {
    /// name, named
    ///
    /// Returns: the word the text holds for it; the pin a word names, none for another word
    pub fn name(self) -> &'static str {
        match self {
            Self::Start => "start",
            Self::End => "end",
            Self::Both => "both",
            Self::Centre => "centre",
            Self::Scaled => "scaled",
        }
    }

    pub fn named(name: &str) -> Option<Self> {
        [
            Self::Start,
            Self::End,
            Self::Both,
            Self::Centre,
            Self::Scaled,
        ]
        .into_iter()
        .find(|pin| pin.name() == name)
    }
}

/// ScrollAxes
///
/// Usage:  the axes a frame that clips scrolls along in Play: up and down, across, or both.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScrollAxes {
    Y,
    X,
    Both,
}

impl ScrollAxes {
    /// name, named
    ///
    /// Returns: the word the text holds for it; the axes a word names, none for another word
    pub fn name(self) -> &'static str {
        match self {
            Self::Y => "y",
            Self::X => "x",
            Self::Both => "xy",
        }
    }

    pub fn named(name: &str) -> Option<Self> {
        [Self::Y, Self::X, Self::Both]
            .into_iter()
            .find(|axes| axes.name() == name)
    }
}

/// Stay
///
/// Usage:  what a child of a frame that scrolls does while the rest scrolls: it stays in place (a
/// header, a tab bar), or it scrolls until it meets the frame's edge and stays there.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stay {
    Fixed,
    Sticky,
}

impl Stay {
    /// name, named
    ///
    /// Returns: the word the text holds for it; the stay a word names, none for another word
    pub fn name(self) -> &'static str {
        match self {
            Self::Fixed => "fixed",
            Self::Sticky => "sticky",
        }
    }

    pub fn named(name: &str) -> Option<Self> {
        [Self::Fixed, Self::Sticky]
            .into_iter()
            .find(|stay| stay.name() == name)
    }
}

/// LayoutMore
///
/// Usage:  the settings read from the text, each none when it is not set: a frame's gap and columns
/// past what its packed layout holds, the gap between its lines, its paddings (top, right, bottom,
/// left), whether it wraps, where its children are packed, its columns' widths (those not listed are
/// shared); a child's alignment, the columns and rows it takes (from 2); the least and largest sides
/// of either; what a child no layout places follows of its frame, across then down; the axes a
/// frame scrolls along in Play and where its scroll starts (from 1); what a child of a frame that
/// scrolls does while it scrolls.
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
    pub pins: Option<[Pin; 2]>,
    pub scroll: Option<ScrollAxes>,
    pub scroll_x: Option<u32>,
    pub scroll_y: Option<u32>,
    pub stay: Option<Stay>,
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
/// columns' widths first, then the numbers in their fixed order, then the pins, then the scroll,
/// where it starts and the stay; trailing shared columns, and a value that says nothing (a start, a
/// span of 1, a scroll starting at 0), are left out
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

    if let Some([across, down]) = more
        .pins
        .filter(|pins| pins.iter().any(|pin| *pin != Pin::Start))
    {
        words.push(format!("pins:{},{}", across.name(), down.name()));
    }

    if let Some(scroll) = more.scroll {
        words.push(format!("scroll:{}", scroll.name()));
    }

    for (key, start) in [("sx", more.scroll_x), ("sy", more.scroll_y)] {
        if let Some(start) = start.filter(|start| *start > 0) {
            words.push(format!("{key}:{start}"));
        }
    }

    if let Some(stay) = more.stay {
        words.push(format!("stay:{}", stay.name()));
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
            "pins" => {
                let (across, down) = value.split_once(',')?;
                more.pins = Some([Pin::named(across)?, Pin::named(down)?]);
            }
            "scroll" => more.scroll = Some(ScrollAxes::named(value)?),
            "stay" => more.stay = Some(Stay::named(value)?),
            "sx" => more.scroll_x = Some(whole(value, 1, MOST_SIDE)?),
            "sy" => more.scroll_y = Some(whole(value, 1, MOST_SIDE)?),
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

/// PinnedSide
///
/// Usage:  what holds a pinned child's side: the one it has whatever its frame's, when it has one (a
/// text's lines, an icon), its least and its largest.
#[derive(Clone, Copy, Debug)]
pub struct PinnedSide {
    pub own: Option<f64>,
    pub least: f64,
    pub most: f64,
}

/// pin_side
///
/// Args:    pin: what a child follows along an axis; at, side: its place from its frame's start and
///          its side along that axis; was, now: the frame's side before and after; hold: what holds
///          the child's own
/// Returns: its place from the frame's start and its side, in the frame's new one
/// Purpose: one rule for the page (board.layout-more.ts, pinSide) and the server
pub fn pin_side(pin: Pin, at: f64, side: f64, was: f64, now: f64, hold: PinnedSide) -> (f64, f64) {
    let ratio = if was > 0.0 { now / was } else { 1.0 };
    let held = |wanted: f64| hold.least.max(hold.most.min(wanted));
    let next = hold.own.unwrap_or_else(|| match pin {
        Pin::Both => held(side + now - was),
        Pin::Scaled => held(side * ratio),
        _ => side,
    });
    let placed = match pin {
        Pin::Start | Pin::Both => at,
        Pin::End => now - (was - at - side) - next,
        Pin::Centre => at + side / 2.0 + (now - was) / 2.0 - next / 2.0,
        Pin::Scaled => (at + side / 2.0) * ratio - next / 2.0,
    };

    (placed, next)
}
