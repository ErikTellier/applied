// What a brick's look says past its columns (docs/specs/inspector-looks.md), as
// packages/contracts/src/board.style-more.ts defines it: the fills over its first one, its corners
// one by one, the sides its border is drawn on, its flip, its picture's crop, its whole opacity,
// the effects past its first shadow, and its text's spacing, case, place and lines.
//
// A brick holds it as a short text, empty for every brick of before: words in a fixed order, each a
// key and its value ("fills:l,90,0,12,100,100,40,100 corners:24,24,0,0 sides:b"). What a column
// holds stays there and comes first: the colour then the picture under the fills, the shadow under
// the effects. The shared fixtures (packages/contracts/fixtures/styles.json) hold both sides to the
// same reading.
//
// A colour is a paint id (docs/specs/free-values.md): under FIRST_BOARD_COLOR, one of the theme's, a
// fill's and a stop's read in BRICK_FILLS as `fill` is, an effect's in BRICK_COLORS as a shadow's is.

use crate::brick::MAX_PAINT;

/// The longest text, in characters.
pub const MAX_STYLE_MORE: usize = 1_000;

/// The most fills listed, and the most effects.
pub const MAX_FILLS: usize = 4;
pub const MAX_EFFECTS: usize = 4;

/// The fewest and the most stops of a gradient.
pub const MIN_STOPS: usize = 2;
pub const MAX_STOPS: usize = 6;

/// The largest corner, in board units.
pub const MAX_CORNER: i32 = 2_000;

/// The largest zoom of a picture in its box, in percent: 100 covers the box.
pub const MAX_CROP_ZOOM: i32 = 800;

/// A crop's place: 0 shows the picture's start, CROP_PLACES its end, the middle is today's.
pub const CROP_PLACES: i32 = 1_000;

/// The ranges of an effect's values, in board units.
pub const MIN_EFFECT_OFFSET: i32 = -64;
pub const MAX_EFFECT_OFFSET: i32 = 63;
pub const MAX_EFFECT_BLUR: i32 = 64;
pub const MIN_SPREAD: i32 = -32;
pub const MAX_SPREAD: i32 = 64;

/// The ranges of a text's letter spacing, in percent of its size, and of its lines at most.
pub const MIN_SPACING: i32 = -10;
pub const MAX_LETTER_SPACING: i32 = 50;
pub const MAX_LINES: i32 = 20;

/// The sides a border may be drawn on, as bits, and all of them: today's border.
pub const SIDE_TOP: u8 = 1;
pub const SIDE_RIGHT: u8 = 2;
pub const SIDE_BOTTOM: u8 = 4;
pub const SIDE_LEFT: u8 = 8;
pub const ALL_SIDES: u8 = 15;

/// The flips, as bits: left to right, top to bottom.
pub const FLIP_ACROSS: u8 = 1;
pub const FLIP_DOWN: u8 = 2;

/// GradientStop
///
/// Usage:  a stop: its place and its opacity in percent, its colour a paint id.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GradientStop {
    pub place: i32,
    pub color: u8,
    pub opacity: i32,
}

/// FillKind
///
/// Usage:  a colour, a gradient of MIN_STOPS to MAX_STOPS stops in their places' order, its angle in
/// degrees (0 upwards, clockwise), or the brick's own picture drawn there rather than under the list.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FillKind {
    Colour {
        color: u8,
        opacity: i32,
    },
    Linear {
        angle: i32,
        stops: Vec<GradientStop>,
    },
    Radial {
        stops: Vec<GradientStop>,
    },
    Picture {
        opacity: i32,
    },
}

/// Fill
///
/// Usage:  a fill over the brick's first; hidden, it is kept and not drawn.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Fill {
    pub hidden: bool,
    pub kind: FillKind,
}

/// Shade
///
/// Usage:  a shadow's values, in board units, its colour a paint id and its opacity in percent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shade {
    pub x: i32,
    pub y: i32,
    pub blur: i32,
    pub spread: i32,
    pub color: u8,
    pub opacity: i32,
}

/// EffectKind
///
/// Usage:  a drop or an inner shadow, the blur of the box, or the blur of what lies behind it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EffectKind {
    Drop(Shade),
    Inner(Shade),
    Layer(i32),
    Background(i32),
}

/// Effect
///
/// Usage:  an effect over the brick's first shadow; hidden, it is kept and not drawn.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Effect {
    pub hidden: bool,
    pub kind: EffectKind,
}

/// Crop
///
/// Usage:  where the picture stands along each axis, 0 to CROP_PLACES, and its zoom in percent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Crop {
    pub x: i32,
    pub y: i32,
    pub zoom: i32,
}

/// TextCase
///
/// Usage:  how a text is drawn when it is not as typed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TextCase {
    Upper,
    Lower,
    Title,
}

/// VerticalAlign
///
/// Usage:  a text's place in its box when it is not its shape's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VerticalAlign {
    Top,
    Middle,
    Bottom,
}

const CASES: [(&str, TextCase); 3] = [
    ("upper", TextCase::Upper),
    ("lower", TextCase::Lower),
    ("title", TextCase::Title),
];
const VERTICALS: [(&str, VerticalAlign); 3] = [
    ("top", VerticalAlign::Top),
    ("middle", VerticalAlign::Middle),
    ("bottom", VerticalAlign::Bottom),
];
const SIDE_LETTERS: &str = "trbl";
const FLIP_LETTERS: &str = "hv";

/// StyleMore
///
/// Usage:  the settings read from the text, each none or empty when it is not set: the fills over
/// the brick's colour and picture and the effects over its shadow, from the lowest to the highest;
/// the top left, top right, bottom right and bottom left radii; the border's sides (SIDE_ bits) and
/// the flips (FLIP_ bits); the picture's crop; the whole object's opacity in percent; the text's
/// letter spacing in percent of its size, its case, its place and the most lines it is drawn on.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct StyleMore {
    pub fills: Vec<Fill>,
    pub corners: Option<[i32; 4]>,
    pub sides: Option<u8>,
    pub flip: Option<u8>,
    pub crop: Option<Crop>,
    pub opacity: Option<i32>,
    pub effects: Vec<Effect>,
    pub spacing: Option<i32>,
    pub case: Option<TextCase>,
    pub vertical: Option<VerticalAlign>,
    pub lines: Option<i32>,
}

impl StyleMore {
    /// paints
    ///
    /// Returns: the paint id of every colour it holds, its fills' then its effects', hidden ones too
    pub fn paints(&self) -> Vec<u8> {
        let stops = |stops: &[GradientStop]| stops.iter().map(|stop| stop.color).collect();
        let fills = self.fills.iter().flat_map(|fill| match &fill.kind {
            FillKind::Colour { color, .. } => vec![*color],
            FillKind::Linear { stops: held, .. } | FillKind::Radial { stops: held } => stops(held),
            FillKind::Picture { .. } => Vec::new(),
        });
        let effects = self.effects.iter().filter_map(|effect| match effect.kind {
            EffectKind::Drop(shade) | EffectKind::Inner(shade) => Some(shade.color),
            EffectKind::Layer(_) | EffectKind::Background(_) => None,
        });

        fills.chain(effects).collect()
    }
}

// The letters of the bits set, in their order
fn letters_of(bits: u8, letters: &str) -> String {
    letters
        .chars()
        .enumerate()
        .filter(|(i, _)| bits & (1 << i) != 0)
        .map(|(_, letter)| letter)
        .collect()
}

fn joined(values: &[i32]) -> String {
    let values: Vec<String> = values.iter().map(i32::to_string).collect();
    values.join(",")
}

fn stops_text(stops: &[GradientStop]) -> String {
    let stops: Vec<String> = stops
        .iter()
        .map(|stop| joined(&[stop.place, stop.color.into(), stop.opacity]))
        .collect();
    stops.join(",")
}

fn shade_text(shade: &Shade) -> String {
    joined(&[
        shade.x,
        shade.y,
        shade.blur,
        shade.spread,
        shade.color.into(),
        shade.opacity,
    ])
}

fn fill_text(fill: &Fill) -> String {
    let hidden = if fill.hidden { "-" } else { "" };

    match &fill.kind {
        FillKind::Colour { color, opacity } => format!("{hidden}c,{color},{opacity}"),
        FillKind::Linear { angle, stops } => format!("{hidden}l,{angle},{}", stops_text(stops)),
        FillKind::Radial { stops } => format!("{hidden}r,{}", stops_text(stops)),
        FillKind::Picture { opacity } => format!("{hidden}p,{opacity}"),
    }
}

fn effect_text(effect: &Effect) -> String {
    let hidden = if effect.hidden { "-" } else { "" };

    match &effect.kind {
        EffectKind::Drop(shade) => format!("{hidden}d,{}", shade_text(shade)),
        EffectKind::Inner(shade) => format!("{hidden}i,{}", shade_text(shade)),
        EffectKind::Layer(blur) => format!("{hidden}l,{blur}"),
        EffectKind::Background(blur) => format!("{hidden}b,{blur}"),
    }
}

/// format_style
///
/// Args:    style: settings, each within its range
/// Returns: the text a brick holds for them, "" for none, in a fixed order; a value that says
/// nothing (an empty list, all the sides, an opacity of 100, a spacing of 0, the picture covering
/// its box from its middle) is left out
pub fn format_style(style: &StyleMore) -> String {
    let mut words: Vec<String> = Vec::new();

    if !style.fills.is_empty() {
        let fills: Vec<String> = style.fills.iter().map(fill_text).collect();
        words.push(format!("fills:{}", fills.join(";")));
    }

    if let Some(corners) = &style.corners {
        words.push(format!("corners:{}", joined(corners)));
    }

    if let Some(sides) = style.sides.filter(|&sides| sides != ALL_SIDES) {
        words.push(format!("sides:{}", letters_of(sides, SIDE_LETTERS)));
    }

    if let Some(flip) = style.flip.filter(|&flip| flip != 0) {
        words.push(format!("flip:{}", letters_of(flip, FLIP_LETTERS)));
    }

    let covering = Crop {
        x: CROP_PLACES / 2,
        y: CROP_PLACES / 2,
        zoom: 100,
    };

    if let Some(crop) = style.crop.filter(|&crop| crop != covering) {
        words.push(format!("crop:{}", joined(&[crop.x, crop.y, crop.zoom])));
    }

    if let Some(opacity) = style.opacity.filter(|&opacity| opacity != 100) {
        words.push(format!("opacity:{opacity}"));
    }

    if !style.effects.is_empty() {
        let effects: Vec<String> = style.effects.iter().map(effect_text).collect();
        words.push(format!("effects:{}", effects.join(";")));
    }

    if let Some(spacing) = style.spacing.filter(|&spacing| spacing != 0) {
        words.push(format!("spacing:{spacing}"));
    }

    if let Some((name, _)) = CASES.iter().find(|(_, case)| Some(*case) == style.case) {
        words.push(format!("case:{name}"));
    }

    if let Some((name, _)) = VERTICALS
        .iter()
        .find(|(_, place)| Some(*place) == style.vertical)
    {
        words.push(format!("valign:{name}"));
    }

    if let Some(lines) = style.lines {
        words.push(format!("lines:{lines}"));
    }

    words.join(" ")
}

const PERCENT: (i32, i32) = (0, 100);
const PAINT: (i32, i32) = (0, MAX_PAINT as i32);
const OFFSET: (i32, i32) = (MIN_EFFECT_OFFSET, MAX_EFFECT_OFFSET);
const BLUR: (i32, i32) = (0, MAX_EFFECT_BLUR);
const SPREAD: (i32, i32) = (MIN_SPREAD, MAX_SPREAD);
const PLACE: (i32, i32) = (0, CROP_PLACES);

// A whole number within a range, four digits at most
fn whole(text: &str, (least, most): (i32, i32)) -> Option<i32> {
    let digits = text.strip_prefix('-').unwrap_or(text);
    let written =
        (1..=4).contains(&digits.len()) && digits.bytes().all(|byte| byte.is_ascii_digit());

    written
        .then(|| text.parse().ok())
        .flatten()
        .filter(|value| (least..=most).contains(value))
}

// As many whole numbers as ranges, each within its own
fn numbers<const N: usize>(items: &[&str], ranges: [(i32, i32); N]) -> Option<[i32; N]> {
    if items.len() != N {
        return None;
    }

    let values: Option<Vec<i32>> = items
        .iter()
        .zip(ranges)
        .map(|(item, range)| whole(item, range))
        .collect();
    values?.try_into().ok()
}

fn read_stops(items: &[&str]) -> Option<Vec<GradientStop>> {
    if !(MIN_STOPS * 3..=MAX_STOPS * 3).contains(&items.len()) {
        return None;
    }

    // A last one cut short is refused by `numbers`
    let stops: Option<Vec<GradientStop>> = items
        .chunks(3)
        .map(|stop| {
            let [place, color, opacity] = numbers(stop, [PERCENT, PAINT, PERCENT])?;
            Some(GradientStop {
                place,
                color: color as u8,
                opacity,
            })
        })
        .collect();

    // In their places' order
    stops.filter(|stops| stops.windows(2).all(|pair| pair[0].place <= pair[1].place))
}

// A list's item: whether it is hidden, its kind's letter and its values
fn item_of(text: &str) -> (bool, &str, Vec<&str>) {
    let hidden = text.strip_prefix('-');
    let mut values = hidden.unwrap_or(text).split(',');
    let kind = values.next().unwrap_or_default();

    (hidden.is_some(), kind, values.collect())
}

fn read_fill(text: &str) -> Option<Fill> {
    let (hidden, kind, items) = item_of(text);
    let kind = match kind {
        "c" => {
            let [color, opacity] = numbers(&items, [PAINT, PERCENT])?;
            FillKind::Colour {
                color: color as u8,
                opacity,
            }
        }
        "l" => {
            let (angle, stops) = items.split_first()?;
            FillKind::Linear {
                angle: whole(angle, (0, 359))?,
                stops: read_stops(stops)?,
            }
        }
        "r" => FillKind::Radial {
            stops: read_stops(&items)?,
        },
        "p" => {
            let [opacity] = numbers(&items, [PERCENT])?;
            FillKind::Picture { opacity }
        }
        _ => return None,
    };

    Some(Fill { hidden, kind })
}

fn read_shade(items: &[&str]) -> Option<Shade> {
    let [x, y, blur, spread, color, opacity] =
        numbers(items, [OFFSET, OFFSET, BLUR, SPREAD, PAINT, PERCENT])?;

    Some(Shade {
        x,
        y,
        blur,
        spread,
        color: color as u8,
        opacity,
    })
}

fn read_effect(text: &str) -> Option<Effect> {
    let (hidden, kind, items) = item_of(text);
    let kind = match kind {
        "d" => EffectKind::Drop(read_shade(&items)?),
        "i" => EffectKind::Inner(read_shade(&items)?),
        "l" => EffectKind::Layer(numbers(&items, [BLUR])?[0]),
        "b" => EffectKind::Background(numbers(&items, [BLUR])?[0]),
        _ => return None,
    };

    Some(Effect { hidden, kind })
}

// A list's items, none when it has more than `most` or one is not read
fn list_of<T>(text: &str, most: usize, read: fn(&str) -> Option<T>) -> Option<Vec<T>> {
    let items: Option<Vec<T>> = text.split(';').map(read).collect();
    items.filter(|items| items.len() <= most)
}

// The bits of letters, none for no letter and for one that is not of them
fn bits_of(text: &str, letters: &str) -> Option<u8> {
    let bits: Option<Vec<u8>> = text
        .chars()
        .map(|letter| letters.find(letter).map(|at| 1u8 << at))
        .collect();
    bits.map(|bits| bits.iter().fold(0, |all, bit| all | bit))
        .filter(|&bits| bits != 0)
}

// The text's settings, none when a word of it is unknown or out of its range
fn read(text: &str) -> Option<StyleMore> {
    let mut style = StyleMore::default();

    if text.is_empty() {
        return Some(style);
    }

    for word in text.split(' ') {
        let (key, value) = word.split_once(':')?;
        let items: Vec<&str> = value.split(',').collect();

        match key {
            "fills" => {
                style.fills = list_of(value, MAX_FILLS, read_fill)?;
                let picture = |fill: &&Fill| matches!(fill.kind, FillKind::Picture { .. });

                // The brick has one picture
                if style.fills.iter().filter(picture).count() > 1 {
                    return None;
                }
            }
            "corners" => style.corners = Some(numbers(&items, [(0, MAX_CORNER); 4])?),
            "sides" => style.sides = Some(bits_of(value, SIDE_LETTERS)?),
            "flip" => style.flip = Some(bits_of(value, FLIP_LETTERS)?),
            "crop" => {
                let [x, y, zoom] = numbers(&items, [PLACE, PLACE, (100, MAX_CROP_ZOOM)])?;
                style.crop = Some(Crop { x, y, zoom });
            }
            "opacity" => style.opacity = Some(whole(value, PERCENT)?),
            "effects" => {
                style.effects = list_of(value, MAX_EFFECTS, read_effect)?;
                let layer = |effect: &&Effect| matches!(effect.kind, EffectKind::Layer(_));
                let behind = |effect: &&Effect| matches!(effect.kind, EffectKind::Background(_));

                // One blur of each kind
                if style.effects.iter().filter(layer).count() > 1
                    || style.effects.iter().filter(behind).count() > 1
                {
                    return None;
                }
            }
            "spacing" => style.spacing = Some(whole(value, (MIN_SPACING, MAX_LETTER_SPACING))?),
            "case" => style.case = Some(CASES.iter().find(|(name, _)| *name == value)?.1),
            "valign" => {
                style.vertical = Some(VERTICALS.iter().find(|(name, _)| *name == value)?.1);
            }
            "lines" => style.lines = Some(whole(value, (1, MAX_LINES))?),
            _ => return None,
        }
    }

    Some(style)
}

/// parse_style
///
/// Args:    text: a brick's, "" for none
/// Returns: its settings, none of them for a text is_style_more refuses
pub fn parse_style(text: &str) -> StyleMore {
    read(text).unwrap_or_default()
}

/// is_style_more
///
/// Args:    text: any
/// Returns: whether it is a text of settings as format_style writes them: each known, within its
/// range, once and in order, MAX_STYLE_MORE characters at most
pub fn is_style_more(text: &str) -> bool {
    text.len() <= MAX_STYLE_MORE && read(text).is_some_and(|style| format_style(&style) == text)
}
