// The bricks' texts as the portals' thumbnails paint them (docs/specs/text-sharpness.md): in the
// board's faces (docs/specs/typography.md: Inter, Source Serif 4, JetBrains Mono and Caveat in their
// weights, upright or italic), read from the TTFs built into the server (fonts/, under the SIL Open
// Font Licence), laid out by the front's rules (apps/web/src/board/text-layout.ts) so a thumbnail
// shows the words the board shows, wrapped and cut at the same places. A glyph's advance alone
// spaces the characters, as the board's GPU texts are spaced; a character the font lacks is left
// out, as there.
//
// A rich text (docs/specs/rich-text.md) is laid out a line at a time, each line in its face (its
// brick's font, in bold, in italic or in JetBrains Mono), at its size and line height: a title one size up, bold and centred; a bullet a "•" and a hanging indent; a divider a
// rule across the text box, half a line tall. The faces besides Inter Regular are fontsource's
// latin subsets (@fontsource/inter, source-serif-4, jetbrains-mono and caveat), turned from WOFF into
// TTF by scripts/woff-to-ttf.mjs; Inter's licence is fonts/OFL.txt, the others' fonts/OFL-*.txt.
//
// A look may ask more of a text (docs/specs/inspector-looks.md, items 13 to 17; text_looks.rs): space
// between its letters, capitals, its place from top to bottom, the most lines it shows; and a line
// may be underlined or struck through.

use std::sync::OnceLock;

use crate::text_marks::{
    CHECK_INDENT, CHECK_SIDE, LINK_PAD, LINK_TALL, MARK_BLUE, MARK_GREY, Mark, link_pad, paint_mark,
};
use ab_glyph::{Font, FontRef, GlyphId, PxScale, ScaleFont, point};
use applied_contracts::brick::{
    ALIGN_CENTER, ALIGN_LEFT, ALIGN_RIGHT, FRAME_TITLE_GAP, MAX_BRICK_SIDE, MIN_BRICK_SIDE,
    MIN_TEXT_SIDE, SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_GRID, SHAPE_NOTE,
    SHAPE_RECTANGLE, SHAPE_TEXT, font_of, text_size_up, text_units,
};
use applied_contracts::look::{figure_text_shares, free_look_of};
use applied_contracts::rich_text::{
    FORMULA_COLOR, LINE_BULLET, LINE_DIVIDER, LINE_DONE, LINE_FORMULA, LINE_NAME, LINE_RESULT,
    LINE_SET, LINE_TITLE, LINE_TODO, LinkKind, RUN_MARK, RichLine, RunPart, TextLink, link_words,
    parse_lines, split_runs, tone_of, without_runs, write_link, write_run,
};
use applied_contracts::set_formula::{SET_LEAST, SetFormula, fit_set, read_set};

use crate::grid_paint::grid_height;
use crate::text_looks::TextLooks;

// The twenty faces that have a font of their own, in their indexes' order (docs/specs/typography.md):
// a face is five bits, a brick's font (its family in bits 0-1, its weight in bits 2-3, font_of) and
// FACE_ITALIC; packages/contracts/fixtures/faces.json holds the same table, checked on both sides
const FACES: [(usize, &[u8]); 20] = [
    (0, include_bytes!("../fonts/Inter-Regular.ttf")),
    (1, include_bytes!("../fonts/SourceSerif4-Regular.ttf")),
    (2, include_bytes!("../fonts/JetBrainsMono-Regular.ttf")),
    (3, include_bytes!("../fonts/Caveat-Regular.ttf")),
    (4, include_bytes!("../fonts/Inter-Medium.ttf")),
    (5, include_bytes!("../fonts/SourceSerif4-Medium.ttf")),
    (6, include_bytes!("../fonts/JetBrainsMono-Medium.ttf")),
    (8, include_bytes!("../fonts/Inter-SemiBold.ttf")),
    (9, include_bytes!("../fonts/SourceSerif4-SemiBold.ttf")),
    (10, include_bytes!("../fonts/JetBrainsMono-SemiBold.ttf")),
    (12, include_bytes!("../fonts/Inter-Bold.ttf")),
    (13, include_bytes!("../fonts/SourceSerif4-Bold.ttf")),
    (14, include_bytes!("../fonts/JetBrainsMono-Bold.ttf")),
    (15, include_bytes!("../fonts/Caveat-Bold.ttf")),
    (16, include_bytes!("../fonts/Inter-Italic.ttf")),
    (17, include_bytes!("../fonts/SourceSerif4-Italic.ttf")),
    (18, include_bytes!("../fonts/JetBrainsMono-Italic.ttf")),
    (28, include_bytes!("../fonts/Inter-BoldItalic.ttf")),
    (29, include_bytes!("../fonts/SourceSerif4-BoldItalic.ttf")),
    (30, include_bytes!("../fonts/JetBrainsMono-BoldItalic.ttf")),
];

/// The face of the formulas set as on paper (docs/specs/formulas-for-people.md, item 30): STIX Two Math, cut to
/// the signs their layout uses. Its size beside the text's, and the space over and under a formula, as a share
/// of the text's (text-layout.ts, SET_SIZE and SET_SPACE).
pub const MATH_FACE: usize = 32;
const MATH: &[u8] = include_bytes!("../fonts/StixTwoMath.ttf");
pub const SET_SIZE: f64 = 1.2;
const SET_SPACE: f64 = 0.5;

// A formula's size among the words, as a share of theirs; the least space over and under it; the room kept for
// what is glued to it, a comma or a "…"; and how far their baseline is under their line's middle, about
// (text-layout.ts, RUN_SIZE to RUN_DROP)
const RUN_SIZE: f64 = 1.1;
const RUN_GAP: f64 = 0.12;
const RUN_BESIDE: f64 = 1.0;
const RUN_DROP: f64 = 0.35;

/// How many faces there are, those drawn by another included: 4 families, 4 weights, 2 slopes.
pub const FACE_COUNT: usize = 33;

/// A face's bit for italic, above its font's.
pub const FACE_ITALIC: usize = 16;

/// Inter Regular's index, a plain text's face.
const REGULAR: usize = 0;

// The families the rules below name, by their index in FONT_FAMILIES, and the bold weight's index
const FAMILY_SERIF: usize = 1;
const FAMILY_MONO: u8 = 2;
const FAMILY_HAND: usize = 3;
const WEIGHT_BOLD: u8 = 3;

/// The bullet drawn before a bullet line's text, and the space after it.
pub const BULLET: &str = "• ";

/// A divider rule's thickness, in board units.
pub const RULE_WIDTH: f64 = 1.5;

// A line's underline and the rule through it, as shares of its size (text-layout.ts, UNDERLINE_DROP,
// STRIKE_RISE, RULE_SHARE), a board unit thick at least
const UNDERLINE_DROP: f64 = 0.12;
const STRIKE_RISE: f64 = 0.3;
const RULE_SHARE: f64 = 1.0 / 14.0;

/// The space between a brick's edge and its text, in board units.
pub const TEXT_PADDING: f64 = 12.0;

/// What that space becomes, the widest first, where a text would be cut otherwise (text-layout.ts,
/// TIGHT_PADDINGS).
const TIGHT_PADDINGS: [f64; 3] = [8.0, 4.0, 2.0];

/// The space between a free text's edge and its text, in board units.
pub const FREE_TEXT_PADDING: f64 = 4.0;

// The height of the capitals of Inter, as a share of their size
const CAPITALS: f64 = 0.727;

/// A line's height, as a share of the text's size.
pub const LINE_HEIGHT_RATIO: f64 = 20.0 / 14.0;

/// line_ratio
///
/// Args:    line_height: a brick's or an arrow's, in percent of its size, 0 for the default
/// Returns: a line's height, as a share of the text's size (docs/specs/typography.md)
pub fn line_ratio(line_height: u8) -> f64 {
    if line_height == 0 {
        LINE_HEIGHT_RATIO
    } else {
        f64::from(line_height) / 100.0
    }
}

const ELLIPSIS: &str = "…";

// A face, read once, and its measures at a size of 1
struct Lettering {
    font: FontRef<'static>,
    // Board units of height a unit of em takes in ab_glyph's scale (its ascent to descent)
    height_per_em: f32,
    // How far below a line's middle its baseline lies, twice, as a share of the em: its capitals'
    // height when they are centred (Inter, JetBrains Mono), its ascent less its descent for the
    // serif and the hand, as the browser and the board centre them (text-faces.ts)
    centring: f64,
}

// A face by its index, each read the first time it is asked for
fn lettering(face: usize) -> Option<&'static Lettering> {
    static LETTERINGS: [OnceLock<Option<Lettering>>; FACE_COUNT] =
        [const { OnceLock::new() }; FACE_COUNT];
    let face = drawn_face(face);

    LETTERINGS
        .get(face)?
        .get_or_init(|| {
            let bytes = if face == MATH_FACE {
                MATH
            } else {
                FACES.iter().find(|(index, _)| *index == face)?.1
            };
            let font = FontRef::try_from_slice(bytes).ok()?;
            let em = font.units_per_em()?;
            let centring = if matches!(face & 3, FAMILY_SERIF | FAMILY_HAND) {
                f64::from((font.ascent_unscaled() + font.descent_unscaled()) / em)
            } else {
                font.outline(font.glyph_id('H'))
                    .map_or(CAPITALS, |outline| f64::from(outline.bounds.max.y / em))
            };

            Some(Lettering {
                height_per_em: font.height_unscaled() / em,
                centring,
                font,
            })
        })
        .as_ref()
}

/// drawn_face
///
/// Args:    face: a face
/// Returns: the face that draws it: itself, or the nearest weight its family has (the italics are in
///          400 and 700 alone, Caveat in 400 and 700 with no italic)
pub fn drawn_face(face: usize) -> usize {
    if face == MATH_FACE {
        return face;
    }

    let hand = face & 3 == FAMILY_HAND;
    let italic = if hand { 0 } else { face & FACE_ITALIC };

    if italic == 0 && !hand {
        return face & 15;
    }

    // The weights' indexes: 400 and 500 drawn by 400, 600 and 700 by 700
    let weight = if (face >> 2) & 3 >= 2 { 3 << 2 } else { 0 };

    (face & 3) | weight | italic
}

/// face_of
///
/// Args:    font: a brick's (font_of); bold, italic, mono: a line's styles
/// Returns: the index of the face that draws it: bold in 700 whatever the text's weight, mono in
///          JetBrains Mono at that weight, italic in its family's italic
pub fn face_of(font: u8, bold: bool, italic: bool, mono: bool) -> usize {
    let family = if mono { FAMILY_MONO } else { font & 3 };
    let weight = if bold { WEIGHT_BOLD } else { (font >> 2) & 3 };
    let italic = if italic { FACE_ITALIC } else { 0 };

    drawn_face(usize::from(font_of(family, weight)) | italic)
}

/// measure
///
/// Args:    text: a line
/// Returns: its width in Inter Regular at a font size of 1 (the sum of its characters' advances),
///          or None when the font cannot be read
pub fn measure(text: &str) -> Option<f64> {
    measure_in(REGULAR, text)
}

/// measure_in
///
/// Args:    face: a face's index (face_of); text: a line
/// Returns: its width in that face at a font size of 1, or None when the face cannot be read
pub fn measure_in(face: usize, text: &str) -> Option<f64> {
    let lettering = lettering(face)?;
    let scaled = lettering
        .font
        .as_scaled(PxScale::from(lettering.height_per_em));

    Some(
        // A tone, which colours what follows, has no width (docs/specs/formulas.md)
        text.chars()
            .filter(|&c| tone_of(c).is_none())
            .map(|c| f64::from(scaled.h_advance(scaled.glyph_id(c))))
            .sum(),
    )
}

// What writes a line: its face, the space its look adds after each letter but the last, as a share of its
// size, and the room the formulas among its words are made to fit
#[derive(Clone, Copy)]
struct Hand {
    face: usize,
    spacing: f64,
    room: f64,
}

impl Hand {
    fn new(face: usize, spacing: f64) -> Self {
        Self {
            face,
            spacing,
            room: UNBOUNDED,
        }
    }

    // A line's width at a size of 1. The space a look adds comes after no formula
    fn width(self, text: &str) -> Option<f64> {
        if text.contains(RUN_MARK) {
            let parts = split_runs(text);
            let mut width = 0.0;

            for part in &parts {
                width += match part {
                    RunPart::Words(words) => self.width(words)? + self.spacing,
                    RunPart::Run(run) => {
                        let (scale, set) = run_in(run.set, self.room);
                        set.width * scale
                    }
                    RunPart::Link(link) => link_in(link, self)?.1,
                };
            }

            return Some(match parts.last() {
                Some(RunPart::Words(_)) => width - self.spacing,
                _ => width,
            });
        }

        let width = measure_in(self.face, text)?;

        Some(if self.spacing == 0.0 {
            width
        } else {
            let drawn = text.chars().filter(|&c| tone_of(c).is_none()).count();
            width + drawn.saturating_sub(1) as f64 * self.spacing
        })
    }
}

// A formula among the words as its room lets it be, and its size as a share of theirs
fn run_in(places: &str, room: f64) -> (f64, SetFormula) {
    let (scale, set) = fit_set(
        read_set(places),
        (room - RUN_BESIDE).max(RUN_BESIDE) / RUN_SIZE,
    );
    (scale * RUN_SIZE, set)
}

// A link among the words: those it shows, cut when its line's room is less, and its width, with the space on each
// side of them
fn link_in(link: &TextLink<'_>, hand: Hand) -> Option<(String, f64)> {
    let pad = link_pad(link);
    let most = (hand.room - RUN_BESIDE - 2.0 * pad).max(RUN_BESIDE);
    let whole = link_words(link);
    let words = if hand.width(&whole)? <= most {
        whole
    } else {
        fit(hand, &whole, most)?
    };
    let width = hand.width(&words)? + 2.0 * pad;
    Some((words, width))
}

/// written_width
///
/// Args:    font: how a plain text is lettered; line: one of its lines, as typed
/// Returns: its width at a size of 1 as it is drawn: in its case, its letters spaced; None when the
///          face cannot be read
pub fn written_width(font: TextFont, line: &str) -> Option<f64> {
    Hand::new(face_of(font.font, false, false, false), font.looks.spaced())
        .width(&font.looks.drawn(line))
}

/// TextLayout
///
/// Usage:  a text ready to paint, in board units: its lines, their face, font size and line height, its
/// alignment in the room's width, how far below its box's centre the lines' centre lies
/// (a frame's title lies above its frame), and the space after each letter but a line's last, as a
/// share of its size.
#[derive(Clone, Debug, PartialEq)]
pub struct TextLayout {
    pub lines: Vec<String>,
    pub face: usize,
    pub font_size: f64,
    pub line_height: f64,
    pub align: u8,
    pub room: f64,
    pub offset_y: f64,
    pub spacing: f64,
}

/// TextFont
///
/// Usage:  how a brick's text is lettered besides its size (docs/specs/typography.md): its font
/// (font_of), its line height in percent of its size, 0 for the default, and what its look says of
/// it; the default is what every text had before, Inter 400.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TextFont {
    pub font: u8,
    pub line_height: u8,
    pub looks: TextLooks,
}

impl TextFont {
    /// of
    ///
    /// Args:    font, line_height, style_more: a brick's
    /// Returns: how its text is lettered
    pub fn of(font: u8, line_height: u8, style_more: &str) -> Self {
        Self {
            font,
            line_height,
            looks: TextLooks::of(style_more),
        }
    }
}

/// layout_text
///
/// Args:    text, text_size: the brick's text and its size code (text_size_code: a preset's
///          index, or a size of its own); width, height: its box; shape; align: its alignment;
///          font: its font and line height (a frame's title, one line, takes the font alone)
/// Returns: its lines as the board lays them out (text-layout.ts, layoutText), or None when the
///          font cannot be read
pub fn layout_text(
    text: &str,
    text_size: u8,
    width: f64,
    height: f64,
    shape: u8,
    align: u8,
    font: TextFont,
) -> Option<TextLayout> {
    // A size code: a preset's index or a size of its own (docs/specs/free-values.md)
    let font_size = text_units(text_size);
    let line_height = font_size * line_ratio(font.line_height);
    let face = face_of(font.font, false, false, false);

    if shape == SHAPE_FRAME {
        let line_height = font_size * LINE_HEIGHT_RATIO;
        let line = text.split('\n').collect::<Vec<_>>().join(" ");
        let line = line.trim();
        let room = width / font_size;
        let lines = if line.is_empty() {
            Vec::new()
        } else if measure_in(face, line)? <= room {
            vec![line.to_owned()]
        } else {
            vec![fit(Hand::new(face, 0.0), line, room)?]
        };

        return Some(TextLayout {
            lines,
            face,
            font_size,
            line_height,
            align: ALIGN_LEFT,
            room: width,
            offset_y: -(height / 2.0 + FRAME_TITLE_GAP + line_height / 2.0),
            spacing: 0.0,
        });
    }

    let share = match shape {
        SHAPE_ELLIPSE => std::f64::consts::FRAC_1_SQRT_2,
        SHAPE_DIAMOND => 0.5,
        _ => 1.0,
    };
    let looks = font.looks;
    let text = &*looks.drawn(text);
    let spacing = looks.spaced();
    let within = |padding: f64| {
        lines_within(
            text,
            Hand::new(face, spacing),
            font_size,
            line_height,
            (width * share, height * share),
            padding,
            looks,
        )
        .map(|(lines, room)| TextLayout {
            offset_y: looks.placed_down(
                height * share - 2.0 * padding,
                lines.len() as f64 * line_height,
            ),
            lines,
            face,
            font_size,
            line_height,
            align,
            room,
            spacing,
        })
    };

    let inset = line_inset(shape, width, height, width * share, font_size);

    uncut(
        shape,
        inset,
        within,
        // One that shows all the lines its look lets it is not cut by its box
        |layout: &TextLayout| {
            layout.lines.len() < looks.most(usize::MAX)
                && layout.lines.iter().any(|line| line.ends_with(ELLIPSIS))
                && bare(layout.lines.iter().map(String::as_str)) != bare([text])
        },
        |layout| layout.lines.len(),
    )
}

// The padding that gives one line the width an ellipse or a diamond has at its letters' top and
// bottom, its text's box given (text-layout.ts, lineRoom); None for the other shapes, or when that is no more
// than the box's
fn line_inset(shape: u8, width: f64, height: f64, across: f64, font_size: f64) -> Option<f64> {
    let least = TIGHT_PADDINGS[TIGHT_PADDINGS.len() - 1];
    let share = (font_size / height).min(1.0);
    let room = match shape {
        SHAPE_ELLIPSE => width * (1.0 - share * share).sqrt(),
        SHAPE_DIAMOND => width * (1.0 - share),
        _ => return None,
    };
    let inset = (across - (room - 2.0 * least)) / 2.0;

    (inset < least).then_some(inset)
}

// A text laid out with the usual padding of its shape or, when a box would cut it, with the
// widest of the tighter ones that shows it whole, or with `inset` when that shows it on one line;
// with the usual one again when none does
fn uncut<T>(
    shape: u8,
    inset: Option<f64>,
    within: impl Fn(f64) -> Option<T>,
    is_cut: impl Fn(&T) -> bool,
    lines: impl Fn(&T) -> usize,
) -> Option<T> {
    if shape == SHAPE_TEXT {
        return within(FREE_TEXT_PADDING);
    }

    let usual = within(TEXT_PADDING)?;

    if !is_cut(&usual) {
        return Some(usual);
    }

    // The least first: most texts cut are too long for any padding
    if is_cut(&within(TIGHT_PADDINGS[TIGHT_PADDINGS.len() - 1])?) {
        if let Some(inset) = inset {
            let single = within(inset)?;

            if lines(&single) == 1 && !is_cut(&single) {
                return Some(single);
            }
        }

        return Some(usual);
    }

    for padding in TIGHT_PADDINGS {
        let layout = within(padding)?;

        if !is_cut(&layout) {
            return Some(layout);
        }
    }

    Some(usual)
}

// A text's characters, its spaces apart
fn bare<'a>(parts: impl IntoIterator<Item = &'a str>) -> String {
    parts
        .into_iter()
        .flat_map(str::chars)
        .filter(|c| !c.is_whitespace())
        .collect()
}

// A plain text's lines in a box of those sides less the padding, and the width of their room
fn lines_within(
    text: &str,
    hand: Hand,
    font_size: f64,
    line_height: f64,
    (width, height): (f64, f64),
    padding: f64,
    looks: TextLooks,
) -> Option<(Vec<String>, f64)> {
    let room_width = (width - 2.0 * padding).max(0.0);
    let room = room_width / font_size;
    let most = (((height - 2.0 * padding) / line_height + 0.001).floor() as usize).max(1);
    let most = looks.most(most);
    let mut lines = wrap(hand, text, room, most + 1)?;

    if lines.len() > most {
        lines.truncate(most);
        let last = lines.pop().unwrap_or_default();
        lines.push(fit(hand, &last, room)?);
    }

    Some((lines, room_width))
}

/// Lettered
///
/// Usage:  a brick's text as it is measured: its words, its size code (text_size_code), its brick's
/// shape and look (a figure's text lies in a part of its box), whether it is rich, how it is lettered.
pub struct Lettered<'a> {
    pub text: &'a str,
    pub size: u8,
    pub shape: u8,
    pub look: u32,
    pub rich: bool,
    pub font: TextFont,
}

/// text_height
///
/// Args:    lettered: a brick's text; width: its box's
/// Returns: the height of a box as tall as its lines wrapped in that width, those its look shows, never under its
///          shape's least; None when a face cannot be read
/// Purpose: a brick that hugs its text (docs/specs/frame-sizing.md) as tall as the front makes it
///          (text-layout.ts, textHeight), so that what an agent lays out does not move when it is
///          next edited
pub fn text_height(lettered: &Lettered, width: f64) -> Option<f64> {
    // A small table's rows (docs/specs/one-simple-app.md, item 21)
    if lettered.shape == SHAPE_GRID {
        return grid_height(lettered.text, lettered.size, lettered.font, width);
    }

    let free = lettered.shape == SHAPE_TEXT;
    let font_size = text_units(lettered.size);
    let line_height = font_size * line_ratio(lettered.font.line_height);
    let (across, down) = text_shares(lettered.shape, lettered.look);
    let (padding, least) = if free {
        (FREE_TEXT_PADDING, MIN_TEXT_SIDE)
    } else {
        (TEXT_PADDING, MIN_BRICK_SIDE)
    };
    let block = if lettered.rich {
        // Laid out as a rectangle of the text's own width, its padding beside it
        rich_rows(lettered, width * across)?
            .iter()
            .map(|row| row.height)
            .sum()
    } else {
        let room = (width * across - 2.0 * padding).max(0.0) / font_size;
        let looks = lettered.font.looks;
        let most = looks.most(usize::MAX);
        let lines = wrap(
            plain_hand(lettered),
            &looks.drawn(lettered.text),
            room,
            most,
        )?;
        lines.len().min(most) as f64 * line_height
    };
    // A free text keeps one line's height when empty, and a box its smallest side
    let block = if free { block.max(line_height) } else { block };

    Some(
        ((block + 2.0 * padding) / down)
            .ceil()
            .clamp(least, MAX_BRICK_SIDE),
    )
}

/// hugged_width
///
/// Args:    lettered: a brick's text
/// Returns: the width of a box as wide as its longest line (a note's longest word, as it wraps the
///          rest), up to the width a box typed in grows to; None when a face cannot be read
/// Purpose: as text_height, for text-layout.ts' fitBox
pub fn hugged_width(lettered: &Lettered) -> Option<f64> {
    let size = text_units(lettered.size);
    let hand = plain_hand(lettered);
    let free = lettered.shape == SHAPE_TEXT;
    let mut longest: f64 = 0.0;
    let mut set = false;

    if lettered.rich {
        // Those past its lines at most too: the box keeps its width while its text is written whole
        let mut every = Lettered { ..*lettered };
        every.font.looks.lines = None;

        for row in &rich_rows(&every, MAX_BRICK_SIDE * 4.0)? {
            let hand = Hand {
                face: row.face,
                ..hand
            };
            let wide = match (&row.set, &row.runs) {
                (Some(set), _) => set.width,
                (None, Some(runs)) => runs.width / row.font_size,
                (None, None) => hand.width(&row.text)?,
            };
            set |= row.set.is_some();
            longest = longest.max(row.indent + wide * row.font_size);
        }
    } else {
        for paragraph in lettered.font.looks.drawn(lettered.text).split('\n') {
            if free {
                longest = longest.max(hand.width(paragraph.trim())? * size);
                continue;
            }

            let words: Vec<&str> = paragraph.split_whitespace().collect();

            if lettered.shape == SHAPE_NOTE {
                for word in words {
                    longest = longest.max(hand.width(word)? * size);
                }
            } else {
                longest = longest.max(hand.width(&words.join(" "))? * size);
            }
        }
    }

    // A hundredth of a unit over, so the line measured again fits the room it gave
    Some(if free {
        (longest.max(2.0 * size) + 2.0 * FREE_TEXT_PADDING + 0.01)
            .ceil()
            .clamp(MIN_TEXT_SIDE, MAX_BRICK_SIDE)
    } else {
        let (across, _) = text_shares(lettered.shape, lettered.look);
        ((longest + 2.0 * TEXT_PADDING) / across + 0.01)
            .ceil()
            .clamp(
                MIN_BRICK_SIDE,
                if set { SET_MAX_WIDTH } else { HUG_MAX_WIDTH },
            )
    })
}

// What writes a plain text's lines
fn plain_hand(lettered: &Lettered) -> Hand {
    Hand::new(
        face_of(lettered.font.font, false, false, false),
        lettered.font.looks.spaced(),
    )
}

// A rich text's rows, every one its look shows, in a text box `width` wide: a free text's, or a box's
fn rich_rows(lettered: &Lettered, width: f64) -> Option<Vec<RichRow>> {
    let shape = if lettered.shape == SHAPE_TEXT {
        SHAPE_TEXT
    } else {
        SHAPE_RECTANGLE
    };

    layout_rich(
        lettered.text,
        lettered.size,
        width,
        UNBOUNDED,
        shape,
        ALIGN_LEFT,
        lettered.font,
    )
    .map(|layout| layout.rows)
}

// The widest a box grows to with its text (text-layout.ts, FIT_MAX_WIDTH)
const HUG_MAX_WIDTH: f64 = 400.0;

/// The widest a block grows to with a formula set (docs/specs/formulas-for-people.md, item 37).
pub const SET_MAX_WIDTH: f64 = 1200.0;

// A height no text reaches, in board units
const UNBOUNDED: f64 = 1.0e7;

// The shares of a brick's width and height its text's box spans (text-layout.ts, textSharesOf)
fn text_shares(shape: u8, look: u32) -> (f64, f64) {
    match shape {
        SHAPE_ELLIPSE => (
            std::f64::consts::FRAC_1_SQRT_2,
            std::f64::consts::FRAC_1_SQRT_2,
        ),
        SHAPE_DIAMOND => (0.5, 0.5),
        SHAPE_RECTANGLE => figure_text_shares(free_look_of(look).figure),
        _ => (1.0, 1.0),
    }
}

// A line's words, a formula among them never broken
fn words_of(line: &str) -> Vec<&str> {
    if !line.contains(RUN_MARK) {
        return line.split_whitespace().collect();
    }

    let mut words = Vec::new();
    let mut from = None;
    let mut at = 0;

    for part in split_runs(line) {
        match part {
            RunPart::Words(text) => {
                for (place, c) in text.char_indices() {
                    if !c.is_whitespace() {
                        from.get_or_insert(at + place);
                    } else if let Some(start) = from.take() {
                        words.push(&line[start..at + place]);
                    }
                }

                at += text.len();
            }
            RunPart::Run(run) => {
                from.get_or_insert(at);
                at += write_run(&run).len();
            }
            RunPart::Link(link) => {
                from.get_or_insert(at);
                at += write_link(&link).len();
            }
        }
    }

    words.extend(from.map(|start| &line[start..]));
    words
}

/// wrapped
///
/// Args:    face: a face's index (face_of); text; room: a line's, at a size of 1
/// Returns: its lines wrapped in it, none for an empty text; None when the face cannot be read
pub fn wrapped(face: usize, text: &str, room: f64) -> Option<Vec<String>> {
    wrap(Hand::new(face, 0.0), text, room, usize::MAX)
}

// A text's paragraphs wrapped at their words in the room (at a size of 1, by the hand given), a
// word wider than it cut with "…"; no more than limit lines
fn wrap(hand: Hand, text: &str, room: f64, limit: usize) -> Option<Vec<String>> {
    let mut lines = Vec::new();

    if text.trim().is_empty() {
        return Some(lines);
    }

    for paragraph in text.split('\n') {
        let mut line = String::new();

        for word in words_of(paragraph) {
            let joined = if line.is_empty() {
                word.to_owned()
            } else {
                format!("{line} {word}")
            };

            if hand.width(&joined)? <= room {
                line = joined;
                continue;
            }

            if !line.is_empty() {
                lines.push(line);
            }

            line = if hand.width(word)? <= room {
                word.to_owned()
            } else {
                fit(hand, word, room)?
            };

            if lines.len() >= limit {
                return Some(lines);
            }
        }

        lines.push(line);

        if lines.len() >= limit {
            return Some(lines);
        }
    }

    Some(lines)
}

// A line cut, a character at a time, until it and "…" fit the room (by the hand given)
fn fit(hand: Hand, text: &str, room: f64) -> Option<String> {
    // A formula goes whole
    let mut characters: Vec<String> = split_runs(text)
        .iter()
        .flat_map(|part| match part {
            RunPart::Words(words) => words.chars().map(String::from).collect(),
            RunPart::Run(run) => vec![write_run(run)],
            RunPart::Link(link) => vec![write_link(link)],
        })
        .collect();

    while characters.len() > 1 {
        let cut = characters.concat();

        if hand.width(&format!("{cut}{ELLIPSIS}"))? <= room {
            break;
        }

        characters.pop();
    }

    Some(format!("{}{ELLIPSIS}", characters.concat().trim_end()))
}

/// paint_text
///
/// Args:    layout: a brick's text laid out; centre: its box's centre, in pixels; scale: pixels a
///          board unit; plot: called with a pixel's column, row and coverage, from 0 to 1
/// Purpose: a text's glyphs rasterised where the board draws them: its lines centred on the box,
///          each aligned in the room, its capitals centred in each line's height (text-glyphs.ts)
pub fn paint_text(
    layout: &TextLayout,
    centre: (f64, f64),
    scale: f64,
    mut plot: impl FnMut(i64, i64, f32),
) {
    let Some(lettering) = lettering(layout.face) else {
        return;
    };
    let size = layout.font_size * scale;
    let line_height = layout.line_height * scale;
    let room = layout.room * scale;
    let scaled = lettering
        .font
        .as_scaled(PxScale::from(size as f32 * lettering.height_per_em));
    let spacing = layout.spacing * size;
    let (centre_x, centre_y) = centre;
    let mut baseline = centre_y + layout.offset_y * scale
        - layout.lines.len() as f64 * line_height / 2.0
        + (line_height + lettering.centring * size) / 2.0;

    for line in &layout.lines {
        let ids: Vec<GlyphId> = line.chars().map(|c| scaled.glyph_id(c)).collect();
        let width: f64 = line_width(&scaled, &ids, spacing);
        let mut pen = match layout.align {
            ALIGN_LEFT => centre_x - room / 2.0,
            ALIGN_RIGHT => centre_x + room / 2.0 - width,
            _ => centre_x - width / 2.0,
        };

        for id in ids {
            let glyph =
                id.with_scale_and_position(scaled.scale(), point(pen as f32, baseline as f32));

            if let Some(outlined) = lettering.font.outline_glyph(glyph) {
                let bounds = outlined.px_bounds();
                outlined.draw(|x, y, coverage| {
                    plot(
                        i64::from(bounds.min.x as i32) + i64::from(x),
                        i64::from(bounds.min.y as i32) + i64::from(y),
                        coverage,
                    );
                });
            }

            pen += f64::from(scaled.h_advance(id)) + spacing;
        }

        baseline += line_height;
    }
}

// The width of a line's glyphs, with the space between them, in pixels
fn line_width(
    scaled: &ab_glyph::PxScaleFont<&FontRef<'static>>,
    ids: &[GlyphId],
    spacing: f64,
) -> f64 {
    let advances: f64 = ids.iter().map(|&id| f64::from(scaled.h_advance(id))).sum();

    advances + ids.len().saturating_sub(1) as f64 * spacing
}

/// RichRow
///
/// Usage:  one row of a rich text laid out, in board units: its words (empty for a divider and an
/// empty line), its face (face_of), font size and height, its alignment in its column, how far its
/// column starts from the room's left (a bullet's hanging indent), whether a "•" goes before it (a
/// bullet's first row), whether it is a divider's rule, and whether a rule lies under it or through it.
#[derive(Clone, Debug, PartialEq)]
pub struct RichRow {
    pub text: String,
    pub face: usize,
    pub font_size: f64,
    pub height: f64,
    pub align: u8,
    pub indent: f64,
    pub bullet: bool,
    /// Whether its checkbox is ticked, on the first row of a line that has one.
    pub check: Option<bool>,
    /// For a row of a checkbox's line, the width of the widest of the neighbouring ones, indent included: they start
    /// together whatever the alignment.
    pub across: Option<f64>,
    pub divider: bool,
    pub underline: bool,
    pub strike: bool,
    /// The colour of its own it is drawn in, an index in BRICK_COLORS (a formula's grey); 0 for its
    /// brick's
    pub color: u8,
    /// The letters and rules of a formula set as on paper, for a size of 1, cut to the room there is.
    pub set: Option<SetFormula>,
    /// The words and the formulas of a row that has some among them.
    pub runs: Option<RowRuns>,
}

/// RowRuns
///
/// Usage:  a row that holds formulas among its words (docs/specs/formulas-for-people.md, item 35), in board units: its
///         parts, its width, how far down its words' own line starts and how tall that line is: a tall formula makes
///         its row taller, above its words and under them.
#[derive(Clone, Debug, PartialEq)]
pub struct RowRuns {
    pub parts: Vec<RowPart>,
    pub width: f64,
    pub lead: f64,
    pub band: f64,
}

/// RowPart
///
/// Usage:  words, or a formula with the size it is drawn at, and where it starts from its row's own text.
#[derive(Clone, Debug, PartialEq)]
pub struct RowPart {
    pub x: f64,
    pub words: String,
    pub set: Option<(SetFormula, f64)>,
    /// For a link, `words` being those it shows: its width, whether it is a web address, whether it leads nowhere.
    pub link: Option<(f64, bool, bool)>,
}

// A row with formulas among its words: its parts, and its height, taller when one of them is
fn run_row(text: &str, font_size: f64, band: f64, hand: Hand) -> Option<(f64, RowRuns)> {
    let up = band / 2.0 + RUN_DROP * font_size;
    let (mut over, mut under, mut x) = (up, band - up, 0.0);
    let mut parts = Vec::new();

    for part in split_runs(text) {
        match part {
            RunPart::Words(words) => {
                parts.push(RowPart {
                    x,
                    words: words.to_owned(),
                    set: None,
                    link: None,
                });
                x += (hand.width(words)? + hand.spacing) * font_size;
            }
            RunPart::Run(run) => {
                let (scale, set) = run_in(run.set, hand.room);
                let size = scale * font_size;
                over = over.max(set.ascent * size + RUN_GAP * font_size);
                under = under.max(set.descent * size + RUN_GAP * font_size);
                let start = x;
                x += set.width * size;
                parts.push(RowPart {
                    x: start,
                    words: String::new(),
                    set: Some((set, size)),
                    link: None,
                });
            }
            RunPart::Link(link) => {
                let (words, width) = link_in(&link, hand)?;
                let width = width * font_size;
                parts.push(RowPart {
                    x,
                    words,
                    set: None,
                    link: Some((width, link.kind == LinkKind::Web, link.gone)),
                });
                x += width;
            }
        }
    }

    Some((
        over + under,
        RowRuns {
            parts,
            width: hand.width(text)? * font_size,
            lead: over - up,
            band,
        },
    ))
}

/// RichLayout
///
/// Usage:  a rich text ready to paint, in board units: its rows from the top, the room's width,
/// how far below its box's centre the rows' centre lies (a frame's title lies above it), and the space
/// after each letter but a row's last, as a share of its size.
#[derive(Clone, Debug, PartialEq)]
pub struct RichLayout {
    pub rows: Vec<RichRow>,
    pub room: f64,
    pub offset_y: f64,
    pub spacing: f64,
}

/// rich_line_size
///
/// Args:    kind: a line's (LINE_*); text_size: its brick's size code (text_size_code);
///          line_height: its brick's, in percent of its size, 0 for the default
/// Returns: the line's font size and the height of each of its rows, in board units: a title's
///          size a size up (text_size_up), a row line_ratio of its size, as a plain text's; a divider
///          half the brick's line height
pub fn rich_line_size(kind: u8, text_size: u8, line_height: u8) -> (f64, f64) {
    let size = text_units(text_size);
    let ratio = line_ratio(line_height);

    match kind {
        LINE_TITLE | LINE_RESULT => {
            let up = text_units(text_size_up(text_size));
            (up, up * ratio)
        }
        LINE_DIVIDER => (size, size * ratio / 2.0),
        _ => (size, size * ratio),
    }
}

/// line_face
///
/// Args:    line: a rich text's; font: its brick's
/// Returns: the face that draws it: a title bold, whatever its own flag
pub fn line_face(line: &RichLine, font: u8) -> usize {
    face_of(
        font,
        line.bold || matches!(line.kind, LINE_TITLE | LINE_NAME | LINE_RESULT),
        line.italic,
        line.mono,
    )
}

/// layout_rich
///
/// Args:    text, text_size: a rich brick's text and its size code (text_size_code: a preset's
///          index, or a size of its own); width, height: its box; shape; align: its alignment;
///          font: its font and line height (a frame's title, one line, takes the font alone)
/// Returns: its rows (docs/specs/rich-text.md): each line in its face, at its size, wrapped at its
///          words in the room as a plain text is (a bullet's under its text, past the "• "); the
///          rows the box cannot hold cut, the last one kept ending in "…"; a frame's title one
///          row above it, on the left. None when a face cannot be read.
pub fn layout_rich(
    text: &str,
    text_size: u8,
    width: f64,
    height: f64,
    shape: u8,
    align: u8,
    font: TextFont,
) -> Option<RichLayout> {
    let mut lines = parse_lines(text);

    if shape == SHAPE_FRAME {
        // A title, one line, writes a formula as it is typed
        for line in &mut lines {
            if line.text.contains(RUN_MARK) {
                line.text = without_runs(&line.text).into_owned();
            }
        }

        let font = TextFont {
            font: font.font,
            ..TextFont::default()
        };
        let line = &lines[0];
        let mut rows = Vec::new();

        if line.kind != LINE_DIVIDER && !line.text.trim().is_empty() {
            // On the left, as a frame's title always is, a title too
            let mut row = RichRow {
                align: ALIGN_LEFT,
                ..rich_row(line, text_size, width, ALIGN_LEFT, font)?
            };
            let column = (width - row.indent) / row.font_size;
            let words = line.text.trim();
            row.text = if measure_in(row.face, words)? <= column {
                words.to_owned()
            } else {
                fit(Hand::new(row.face, 0.0), words, column)?
            };
            rows.push(row);
        }

        let line_height = rows
            .first()
            .map_or(rich_line_size(line.kind, text_size, 0).1, |row| row.height);

        return Some(RichLayout {
            rows,
            room: width,
            offset_y: -(height / 2.0 + FRAME_TITLE_GAP + line_height / 2.0),
            spacing: 0.0,
        });
    }

    if font.looks.case.is_some() {
        for line in &mut lines {
            // The letters of a formula are what they are
            line.text = split_runs(&line.text)
                .iter()
                .map(|part| match part {
                    RunPart::Words(words) => font.looks.drawn(words).into_owned(),
                    RunPart::Run(run) => write_run(run),
                    RunPart::Link(link) => write_link(link),
                })
                .collect();
        }
    }

    let share = match shape {
        SHAPE_ELLIPSE => std::f64::consts::FRAC_1_SQRT_2,
        SHAPE_DIAMOND => 0.5,
        _ => 1.0,
    };
    let whole = bare(lines.iter().map(|line| line.text.as_str()));

    uncut(
        shape,
        line_inset(shape, width, height, width * share, text_units(text_size)),
        |padding| {
            let room = (width * share - 2.0 * padding).max(0.0);
            let available = height * share - 2.0 * padding;

            rows_within(text, &lines, text_size, room, available, align, font)
        },
        |layout| {
            layout.rows.len() < font.looks.most(usize::MAX)
                && bare(layout.rows.iter().map(|row| row.text.as_str())) != whole
        },
        |layout| layout.rows.len(),
    )
}

// A rich text's rows in a room of that width and height
fn rows_within(
    text: &str,
    lines: &[RichLine],
    text_size: u8,
    room: f64,
    available: f64,
    align: u8,
    font: TextFont,
) -> Option<RichLayout> {
    let mut rows: Vec<RichRow> = Vec::new();
    let spacing = font.looks.spaced();
    let most = font.looks.most(usize::MAX);

    if text.trim().is_empty() {
        return Some(RichLayout {
            rows,
            room,
            offset_y: 0.0,
            spacing,
        });
    }

    let mut used = 0.0;
    let mut cut = false;

    'lines: for line in lines {
        let first = if line.kind == LINE_SET {
            set_row(line, text_size, room, available, align, font)
        } else {
            rich_row(line, text_size, room, align, font)?
        };
        let column = ((room - first.indent) / first.font_size).max(0.0);
        let hand = Hand {
            room: column,
            ..Hand::new(first.face, spacing)
        };
        let words = if line.kind == LINE_SET {
            vec![line.text.clone()]
        } else if line.kind == LINE_DIVIDER || line.text.trim().is_empty() {
            vec![String::new()]
        } else {
            wrap(hand, &line.text, column, usize::MAX)?
        };

        for (k, words) in words.into_iter().enumerate() {
            let (height, runs) = match words.contains(RUN_MARK) && line.kind != LINE_SET {
                true => run_row(&words, first.font_size, first.height, hand)
                    .map(|(height, runs)| (height, Some(runs)))?,
                false => (first.height, None),
            };

            // The rows the box holds and its look shows, one at least
            if !rows.is_empty() && (used + height > available + 0.001 || rows.len() >= most) {
                cut = true;
                break 'lines;
            }

            used += height;
            rows.push(RichRow {
                text: words,
                height,
                runs,
                bullet: first.bullet && k == 0,
                check: first.check.filter(|_| k == 0),
                ..first.clone()
            });
        }
    }

    if cut
        && let Some(last) = rows
            .last_mut()
            .filter(|row| !row.text.is_empty() && row.set.is_none())
    {
        let column = ((room - last.indent) / last.font_size).max(0.0);
        let hand = Hand {
            room: column,
            ..Hand::new(last.face, spacing)
        };
        last.text = fit(hand, &last.text, column)?;

        if let Some(runs) = &mut last.runs {
            let (lead, band) = (runs.lead, runs.band);
            *runs = RowRuns {
                lead,
                ..run_row(&last.text, last.font_size, band, hand)?.1
            };
        }
    }

    place_checks(&mut rows, spacing)?;

    Some(RichLayout {
        rows,
        room,
        offset_y: font.looks.placed_down(available, used),
        spacing,
    })
}

// Neighbouring checkboxes start together: each of their rows is told how wide the widest is (text-layout.ts too)
fn place_checks(rows: &mut [RichRow], spacing: f64) -> Option<()> {
    for run in rows.chunk_by_mut(|a, b| a.across.is_some() && b.across.is_some()) {
        if run[0].across.is_none() {
            continue;
        }

        let mut across: f64 = 0.0;

        for row in run.iter() {
            let words = match &row.runs {
                Some(runs) => runs.width,
                None => Hand::new(row.face, spacing).width(&row.text)? * row.font_size,
            };
            across = across.max(row.indent + words);
        }

        for row in run {
            row.across = Some(across);
        }
    }

    Some(())
}

// A line's first row, its words left out: its face, size, height, alignment (a title centred) and
// a bullet's indent, the advance of "• " in its face, each with the space its look adds after it
fn rich_row(
    line: &RichLine,
    text_size: u8,
    room: f64,
    align: u8,
    font: TextFont,
) -> Option<RichRow> {
    let (font_size, height) = rich_line_size(line.kind, text_size, font.line_height);
    let face = line_face(line, font.font);
    let bullet = line.kind == LINE_BULLET;
    let check = matches!(line.kind, LINE_TODO | LINE_DONE).then_some(line.kind == LINE_DONE);
    let indent = if check.is_some() {
        (CHECK_INDENT * font_size).min(room)
    } else if bullet {
        let spaces = BULLET.chars().count() as f64 * font.looks.spaced();
        ((measure_in(face, BULLET)? + spaces) * font_size).min(room)
    } else {
        0.0
    };

    Some(RichRow {
        text: String::new(),
        face,
        font_size,
        height,
        align: if line.kind == LINE_TITLE {
            ALIGN_CENTER
        } else {
            align
        },
        indent,
        bullet,
        check,
        across: check.map(|_| 0.0),
        divider: line.kind == LINE_DIVIDER,
        underline: line.underline,
        strike: line.strike,
        color: if matches!(line.kind, LINE_FORMULA | LINE_DONE) {
            FORMULA_COLOR
        } else {
            0
        },
        set: None,
        runs: None,
    })
}

// A formula's row: as large as its room lets it be, its height its own
fn set_row(
    line: &RichLine,
    text_size: u8,
    room: f64,
    available: f64,
    align: u8,
    font: TextFont,
) -> RichRow {
    let (text, least) = rich_line_size(line.kind, text_size, font.line_height);
    let size = text * SET_SIZE;
    let whole = read_set(&line.set);
    let tall = |set: &SetFormula, size: f64| (set.ascent + set.descent) * size + SET_SPACE * text;
    let low = (available / tall(&whole, size)).clamp(SET_LEAST, 1.0);
    let (scale, set) = fit_set(whole, room / size);
    let font_size = size * scale.min(low);

    RichRow {
        text: String::new(),
        face: MATH_FACE,
        font_size,
        height: tall(&set, font_size).max(least),
        align,
        indent: 0.0,
        bullet: false,
        check: None,
        across: None,
        divider: false,
        underline: false,
        strike: false,
        color: 0,
        set: Some(set),
        runs: None,
    }
}

/// paint_rich
///
/// Args:    layout: a rich brick's text laid out; centre: its box's centre, in pixels; scale:
///          pixels a board unit; plot: called with a pixel's column, row and coverage, from 0 to 1,
///          and its colour, an index in BRICK_COLORS, 0 for the brick's
/// Purpose: a rich text's rows painted where the board draws them: centred on the box as a whole,
///          each in its face, aligned in its column, its capitals centred in its height; a bullet's
///          "•" in the indent before its first row; a divider's rule RULE_WIDTH thick (a pixel at
///          least) across the room, in the middle of its row; an underline and the rule through a
///          line as long as its text
pub fn paint_rich(
    layout: &RichLayout,
    centre: (f64, f64),
    scale: f64,
    mut paint: impl FnMut(i64, i64, f32, u8),
) {
    let (centre_x, centre_y) = centre;
    let room = layout.room * scale;
    let left = centre_x - room / 2.0;
    let total: f64 = layout.rows.iter().map(|row| row.height).sum::<f64>() * scale;
    let mut top = centre_y + layout.offset_y * scale - total / 2.0;

    for row in &layout.rows {
        let height = row.height * scale;
        let mut plot = |x: i64, y: i64, coverage: f32| paint(x, y, coverage, row.color);

        if row.divider {
            let thick = (RULE_WIDTH * scale).max(1.0);
            draw_rule(left, room, top + (height - thick) / 2.0, thick, &mut plot);
        } else if let Some(set) = &row.set {
            let size = row.font_size * scale;
            let free = room - set.width * size;
            let pen = left
                + match row.align {
                    ALIGN_LEFT => 0.0,
                    ALIGN_RIGHT => free,
                    _ => free / 2.0,
                };
            let baseline = top + (height + (set.ascent - set.descent) * size) / 2.0;
            draw_set(set, pen, baseline, size, &mut plot);
        } else if let Some(lettering) = lettering(row.face) {
            let size = row.font_size * scale;
            let scaled = lettering
                .font
                .as_scaled(PxScale::from(size as f32 * lettering.height_per_em));
            let (lead, band) = match &row.runs {
                Some(runs) => (runs.lead * scale, runs.band * scale),
                None => (0.0, height),
            };
            let baseline = top + lead + (band + lettering.centring * size) / 2.0;
            let indent = row.indent * scale;
            let column = room - indent;
            let spacing = layout.spacing * size;
            let ids: Vec<GlyphId> = row
                .text
                .chars()
                .filter(|&c| tone_of(c).is_none())
                .map(|c| scaled.glyph_id(c))
                .collect();
            let width = match (row.across, &row.runs) {
                (Some(across), _) => across * scale - indent,
                (None, Some(runs)) => runs.width * scale,
                (None, None) => line_width(&scaled, &ids, spacing),
            };
            let pen = left
                + indent
                + match row.align {
                    ALIGN_LEFT => 0.0,
                    ALIGN_RIGHT => column - width,
                    _ => (column - width) / 2.0,
                };

            if row.bullet {
                let bullet: Vec<GlyphId> = BULLET.chars().map(|c| scaled.glyph_id(c)).collect();
                draw_glyphs(
                    lettering,
                    &scaled,
                    &bullet,
                    pen - indent,
                    baseline,
                    spacing,
                    &mut plot,
                );
            }

            // The middle of its letters as they are drawn, which a square and a link's ground are centred on
            // whatever the font says of its own
            let capitals = if lettering.centring > 0.0 {
                lettering.centring
            } else {
                CAPITALS
            };
            let middle = baseline - capitals * size / 2.0;

            if let Some(ticked) = row.check {
                let (mark, color) = if ticked {
                    (Mark::Ticked, MARK_BLUE)
                } else {
                    (Mark::Empty, MARK_GREY)
                };
                let side = CHECK_SIDE * size;
                paint_mark(
                    mark,
                    pen - indent,
                    middle,
                    (side, side),
                    &mut |x, y, share| {
                        paint(x, y, share, color);
                    },
                );
            }

            if let Some(runs) = &row.runs {
                for part in &runs.parts {
                    let at = pen + part.x * scale;

                    if let Some((set, size)) = &part.set {
                        let mut plot = |x: i64, y: i64, share: f32| paint(x, y, share, row.color);
                        draw_set(set, at, baseline, size * scale, &mut plot);
                        continue;
                    }

                    let ids: Vec<GlyphId> =
                        part.words.chars().map(|c| scaled.glyph_id(c)).collect();

                    if let Some((width, web, gone)) = part.link {
                        let color = if gone { MARK_GREY } else { MARK_BLUE };
                        let mut plot = |x: i64, y: i64, share: f32| paint(x, y, share, color);
                        let width = width * scale;
                        let pad = if web { 0.0 } else { LINK_PAD * size };

                        if !web {
                            let ground = (width, LINK_TALL * size);
                            paint_mark(Mark::Ground, at, middle, ground, &mut plot);
                        }

                        draw_glyphs(
                            lettering,
                            &scaled,
                            &ids,
                            at + pad,
                            baseline,
                            spacing,
                            &mut plot,
                        );

                        if web || gone {
                            let thick = (row.font_size * RULE_SHARE).max(1.0) * scale;
                            let from = if gone {
                                baseline - STRIKE_RISE * size - thick / 2.0
                            } else {
                                baseline + UNDERLINE_DROP * size
                            };
                            draw_rule(at + pad, width - 2.0 * pad, from, thick, &mut plot);
                        }

                        continue;
                    }

                    let mut plot = |x: i64, y: i64, share: f32| paint(x, y, share, row.color);
                    draw_glyphs(lettering, &scaled, &ids, at, baseline, spacing, &mut plot);
                }
            } else if ids.len() == row.text.chars().count() {
                let mut plot = |x: i64, y: i64, share: f32| paint(x, y, share, row.color);
                draw_glyphs(lettering, &scaled, &ids, pen, baseline, spacing, &mut plot);
            } else {
                // Its words one tone after the other (docs/specs/formulas.md)
                let mut at = pen;

                for (color, words) in toned(&row.text) {
                    let color = if color == 0 { row.color } else { color };
                    let ids: Vec<GlyphId> = words.chars().map(|c| scaled.glyph_id(c)).collect();
                    draw_glyphs(
                        lettering,
                        &scaled,
                        &ids,
                        at,
                        baseline,
                        spacing,
                        &mut |x, y, coverage| paint(x, y, coverage, color),
                    );
                    at += line_width(&scaled, &ids, spacing) + spacing;
                }
            }

            let mut plot = |x: i64, y: i64, coverage: f32| paint(x, y, coverage, row.color);

            if !ids.is_empty() {
                let thick = (row.font_size * RULE_SHARE).max(1.0) * scale;
                // As long as the browser's: the space after the last letter with it
                let long = width + spacing;

                if row.underline {
                    let under = baseline + UNDERLINE_DROP * size;
                    draw_rule(pen, long, under, thick, &mut plot);
                }

                if row.strike {
                    let through = baseline - STRIKE_RISE * size - thick / 2.0;
                    draw_rule(pen, long, through, thick, &mut plot);
                }
            }
        }

        top += height;
    }
}

// A formula's letters and rules, from its left and its first baseline, in pixels
fn draw_set(
    set: &SetFormula,
    left: f64,
    baseline: f64,
    size: f64,
    plot: &mut impl FnMut(i64, i64, f32),
) {
    let Some(lettering) = lettering(MATH_FACE) else {
        return;
    };

    for letter in &set.letters {
        let scaled = lettering.font.as_scaled(PxScale::from(
            (size * letter.size) as f32 * lettering.height_per_em,
        ));
        let ids = [scaled.glyph_id(letter.code)];
        let pen = left + letter.x * size;
        draw_glyphs(
            lettering,
            &scaled,
            &ids,
            pen,
            baseline + letter.y * size,
            0.0,
            plot,
        );
    }

    for rule in &set.rules {
        let thick = (rule.height * size).max(1.0);
        // A rule thinner than a pixel is one, about its own middle
        let top = baseline + (rule.y + rule.height / 2.0) * size - thick / 2.0;
        draw_rule(left + rule.x * size, rule.width * size, top, thick, plot);
    }
}

// A line's words, each with the tone it is in, 0 for the line's own colour
fn toned(text: &str) -> Vec<(u8, String)> {
    let mut parts: Vec<(u8, String)> = vec![(0, String::new())];

    for c in text.chars() {
        match (tone_of(c), parts.last_mut()) {
            (Some(color), _) => parts.push((color, String::new())),
            (None, Some((_, words))) => words.push(c),
            (None, None) => {}
        }
    }

    parts.retain(|(_, words)| !words.is_empty());
    parts
}

// A rule from `left`, `long` pixels long and `thick` thick, its top at `from`
fn draw_rule(left: f64, long: f64, from: f64, thick: f64, plot: &mut impl FnMut(i64, i64, f32)) {
    let to = from + thick;

    for y in from.floor() as i64..to.ceil() as i64 {
        // The share of the pixel's height the rule covers
        let coverage = (to.min(y as f64 + 1.0) - from.max(y as f64)).clamp(0.0, 1.0);

        for x in left.round() as i64..(left + long).round() as i64 {
            plot(x, y, coverage as f32);
        }
    }
}

// Glyphs drawn one after the other from the pen, on the baseline, that space after each
fn draw_glyphs(
    lettering: &Lettering,
    scaled: &ab_glyph::PxScaleFont<&FontRef<'static>>,
    ids: &[GlyphId],
    mut pen: f64,
    baseline: f64,
    spacing: f64,
    plot: &mut impl FnMut(i64, i64, f32),
) {
    for &id in ids {
        let glyph = id.with_scale_and_position(scaled.scale(), point(pen as f32, baseline as f32));

        if let Some(outlined) = lettering.font.outline_glyph(glyph) {
            let bounds = outlined.px_bounds();
            outlined.draw(|x, y, coverage| {
                plot(
                    i64::from(bounds.min.x as i32) + i64::from(x),
                    i64::from(bounds.min.y as i32) + i64::from(y),
                    coverage,
                );
            });
        }

        pen += f64::from(scaled.h_advance(id)) + spacing;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::brick::SHAPE_RECTANGLE;

    #[test]
    fn the_font_measures_its_characters() {
        let wide = measure("Order service").expect("Inter is built in");
        // About half an em a character
        assert!(wide > 5.0 && wide < 8.0, "{wide}");
        assert!(measure("W").unwrap_or(0.0) > measure("i").unwrap_or(1.0));
    }

    #[test]
    fn a_text_wraps_at_its_words_in_its_room() {
        let layout = layout_text(
            "Zoom into a service to read it",
            1,
            120.0,
            200.0,
            SHAPE_RECTANGLE,
            0,
            TextFont::default(),
        )
        .expect("Inter is built in");
        assert!(layout.lines.len() >= 2, "{:?}", layout.lines);
        assert!(
            layout
                .lines
                .iter()
                .all(|line| measure(line).unwrap_or(99.0) * 14.0 <= 96.0)
        );
        assert_eq!(layout.lines.join(" "), "Zoom into a service to read it");
    }

    #[test]
    fn a_text_taller_than_its_box_is_cut_with_an_ellipsis() {
        let layout = layout_text(
            "one two three four five six",
            1,
            60.0,
            44.0,
            SHAPE_RECTANGLE,
            0,
            TextFont::default(),
        )
        .expect("Inter is built in");
        assert_eq!(layout.lines.len(), 1);
        assert!(layout.lines[0].ends_with('…'), "{:?}", layout.lines);
    }

    // As the board does (text-layout.ts): the thumbnails show the same lines
    #[test]
    fn a_text_the_padding_would_cut_takes_less_of_it() {
        let lines = |text: &str, size: u8, width: f64, height: f64, shape: u8| {
            let font = TextFont::default();
            let layout = layout_text(text, size, width, height, shape, 0, font).expect("built in");
            (layout.lines, layout.room)
        };

        // A label of 48, an avatar of 24 whose line is as wide as the circle is there
        assert_eq!(
            lines("Late", 11, 48.0, 20.0, SHAPE_RECTANGLE).0,
            vec!["Late"]
        );
        let (avatar, room) = lines("MR", 10, 24.0, 24.0, SHAPE_ELLIPSE);
        assert_eq!(avatar, vec!["MR"]);
        assert!((17.0..18.0).contains(&room), "{room}");
        // Cut whatever the padding: the usual one
        let (cut, room) = lines("Delivered", 14, 60.0, 40.0, SHAPE_RECTANGLE);
        assert!(cut[0].ends_with('…'), "{cut:?}");
        assert_eq!(room, 36.0);
    }

    #[test]
    fn a_frames_title_is_one_line_above_it() {
        let layout = layout_text(
            "Order\nservice",
            1,
            400.0,
            300.0,
            SHAPE_FRAME,
            0,
            TextFont::default(),
        )
        .expect("Inter is built in");
        assert_eq!(layout.lines, vec!["Order service".to_owned()]);
        assert!(layout.offset_y < -150.0);
    }

    #[test]
    fn a_text_is_painted_in_its_box() {
        let layout = layout_text(
            "Hi",
            3,
            100.0,
            60.0,
            SHAPE_RECTANGLE,
            0,
            TextFont::default(),
        )
        .expect("Inter is built in");
        let mut covered = 0.0;
        let mut inside = true;
        paint_text(&layout, (50.0, 30.0), 1.0, |x, y, coverage| {
            covered += coverage;
            inside &= (30..70).contains(&x) && (10..50).contains(&y);
        });
        assert!(covered > 20.0, "{covered}");
        assert!(inside);
    }

    #[test]
    fn every_face_loads_and_measures_its_characters() {
        for face in 0..FACE_COUNT {
            let wide = measure_in(face, "Order").expect("the face is built in");
            assert!(wide > 1.5 && wide < 5.0, "face {face}: {wide}");
        }

        // Mono: every character as wide; bold wider than regular
        let mono = face_of(0, false, false, true);
        assert_eq!(measure_in(mono, "iiii"), measure_in(mono, "WWWW"));
        assert!(measure_in(face_of(0, true, false, false), "Order") > measure("Order"));
    }

    #[test]
    fn a_rich_text_lays_each_line_out_in_its_face_size_and_height() {
        let text = "# Order\n---\n`id: UUID`\n- a bullet that wraps under its own text\n_pay()_";
        let layout = layout_rich(
            text,
            1,
            200.0,
            400.0,
            SHAPE_RECTANGLE,
            ALIGN_LEFT,
            TextFont::default(),
        )
        .expect("built in");
        let rows = &layout.rows;

        // A title one size up (M to L), bold and centred
        assert_eq!((rows[0].font_size, rows[0].face), (18.0, 12));
        assert_eq!(rows[0].height, 18.0 * LINE_HEIGHT_RATIO);
        assert_eq!(rows[0].align, ALIGN_CENTER);
        // A divider half the brick's line, no words
        assert!(rows[1].divider && rows[1].text.is_empty());
        assert_eq!(rows[1].height, 14.0 * LINE_HEIGHT_RATIO / 2.0);
        // Mono, at the brick's size and alignment
        assert_eq!(rows[2].face, face_of(0, false, false, true));
        assert_eq!((rows[2].font_size, rows[2].align), (14.0, ALIGN_LEFT));
        // A bullet wrapped under its text: the "•" before its first row alone, each row indented
        let bullet: Vec<&RichRow> = rows.iter().filter(|row| row.indent > 0.0).collect();
        assert!(bullet.len() >= 2, "{rows:?}");
        assert!(bullet[0].bullet && !bullet[1].bullet);
        assert_eq!(
            bullet[0].indent,
            measure_in(REGULAR, BULLET).unwrap_or(0.0) * 14.0
        );
        // Italic last
        let last = rows.last().expect("rows");
        assert_eq!((last.text.as_str(), last.face), ("pay()", FACE_ITALIC));
    }

    #[test]
    fn a_title_of_the_largest_size_stays_the_largest() {
        let layout = layout_rich(
            "# Big",
            7,
            2000.0,
            400.0,
            SHAPE_RECTANGLE,
            0,
            TextFont::default(),
        )
        .expect("built in");
        assert_eq!(layout.rows[0].font_size, 96.0);
        assert_eq!(rich_line_size(LINE_TITLE, 7, 0).0, 96.0);
    }

    #[test]
    fn a_rich_text_taller_than_its_box_is_cut_with_an_ellipsis() {
        let layout = layout_rich(
            "# Title\none\ntwo\nthree",
            1,
            200.0,
            80.0,
            SHAPE_RECTANGLE,
            0,
            TextFont::default(),
        )
        .expect("built in");
        // 80 less 24 of padding holds the title and one line
        assert_eq!(layout.rows.len(), 2);
        assert!(layout.rows[1].text.ends_with('…'));
    }

    #[test]
    fn a_rich_frames_title_is_one_row_above_it_in_its_face() {
        let layout = layout_rich(
            "# Services",
            1,
            400.0,
            300.0,
            SHAPE_FRAME,
            0,
            TextFont::default(),
        )
        .expect("built in");
        assert_eq!(layout.rows.len(), 1);
        assert_eq!(layout.rows[0].font_size, 18.0);
        assert_eq!(layout.rows[0].align, ALIGN_LEFT);
        assert!(layout.offset_y < -150.0);
    }

    #[test]
    fn a_divider_is_painted_as_a_rule_across_the_room() {
        let layout = layout_rich(
            "a\n---\nb",
            1,
            200.0,
            100.0,
            SHAPE_RECTANGLE,
            0,
            TextFont::default(),
        )
        .expect("built in");
        let mut rule = std::collections::HashSet::new();
        paint_rich(&layout, (100.0, 50.0), 1.0, |x, y, coverage, _| {
            if coverage > 0.0 && y == 50 {
                rule.insert(x);
            }
        });
        // The middle row, from the room's left (12) to its right (188)
        assert_eq!(rule.len(), 176, "{}", rule.len());
    }

    #[test]
    fn a_square_is_centred_on_its_letters() {
        let shape = SHAPE_RECTANGLE;
        let layout = layout_rich("- [ ] HHH", 1, 400.0, 200.0, shape, 0, TextFont::default())
            .expect("built in");
        // The rows each colour is painted on, the grey of the square and the ink of the letters
        let mut seen = std::collections::BTreeMap::<u8, (i64, i64)>::new();
        paint_rich(&layout, (800.0, 400.0), 4.0, |_, y, coverage, color| {
            if coverage > 0.5 {
                let rows = seen.entry(color).or_insert((y, y));
                *rows = (rows.0.min(y), rows.1.max(y));
            }
        });
        let middle = |(top, bottom): (i64, i64)| (top + bottom) / 2;
        assert!(
            (middle(seen[&MARK_GREY]) - middle(seen[&layout.rows[0].color])).abs() <= 1,
            "{seen:?}"
        );
    }

    #[test]
    fn neighbouring_checkboxes_start_together() {
        let font = TextFont::default();
        let text = "- [ ] Ask\n- [x] A longer one\n- a bullet\n- [ ] Alone";
        for align in [ALIGN_CENTER, ALIGN_RIGHT] {
            let layout =
                layout_rich(text, 1, 400.0, 200.0, SHAPE_RECTANGLE, align, font).expect("built in");
            // The first column each row's square is painted on
            let mut lefts = [i64::MAX; 4];
            let height = layout.rows[0].height * 4.0;
            paint_rich(&layout, (800.0, 400.0), 4.0, |x, y, coverage, color| {
                if coverage > 0.5 && (color == MARK_GREY || color == MARK_BLUE) {
                    let row = ((y as f64 - (400.0 - 2.0 * height)) / height) as usize;
                    lefts[row] = lefts[row].min(x);
                }
            });
            assert_eq!(lefts[0], lefts[1], "{lefts:?}");
            assert!(lefts[3] > lefts[0], "{lefts:?}");
            assert_eq!(layout.rows[2].across, None);
        }
    }

    #[test]
    fn a_block_s_words_are_painted_in_their_tones() {
        let text = "\u{E001}Cables\n\u{E002}= \u{E012}Circuits\u{E010} * 3\n\u{E003}540";
        let layout = layout_rich(
            text,
            1,
            220.0,
            116.0,
            SHAPE_RECTANGLE,
            1,
            TextFont::default(),
        )
        .expect("built in");
        assert_eq!(layout.rows.len(), 3);
        assert_eq!(layout.rows[1].color, FORMULA_COLOR);
        assert!(layout.rows[2].font_size > layout.rows[0].font_size);
        let mut seen = std::collections::BTreeSet::new();
        paint_rich(&layout, (110.0, 58.0), 1.0, |_, _, coverage, color| {
            if coverage > 0.0 {
                seen.insert(color);
            }
        });
        assert_eq!(seen.into_iter().collect::<Vec<_>>(), vec![0, 1, 2]);
        // A tone has no width
        assert_eq!(measure("\u{E012}Circuits\u{E010}"), measure("Circuits"));
    }

    // The fixture the front is checked against too (packages/contracts/scripts/faces.mjs)
    fn fixture() -> serde_json::Value {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../packages/contracts/fixtures/faces.json"
        );
        let text = std::fs::read_to_string(path).expect("the fixture is committed");
        serde_json::from_str(&text).expect("JSON")
    }

    #[test]
    fn the_faces_are_the_fronts() {
        let fixture = fixture();
        let faces = fixture["faces"].as_array().expect("faces");
        // The maths font is no face a text chooses
        assert_eq!(faces.len(), MATH_FACE);

        for row in faces {
            let face = row["face"].as_u64().expect("face") as usize;
            let drawn = row["drawn"].as_u64().expect("drawn") as usize;
            assert_eq!(drawn_face(face), drawn, "face {face}");
            assert_eq!(
                FACES.iter().any(|(index, _)| *index == face),
                face == drawn,
                "face {face}"
            );
            // Italic or bold asked of a brick's font
            let font = (face & 15) as u8;
            assert_eq!(face_of(font, false, face >= FACE_ITALIC, false), drawn);
        }
    }

    #[test]
    fn each_face_measures_as_the_fronts() {
        let fixture = fixture();
        let widths = fixture["widths"].as_array().expect("widths");
        assert_eq!(widths.len(), FACES.len() * 3);

        for row in widths {
            let face = row["face"].as_u64().expect("face") as usize;
            let text = row["text"].as_str().expect("text");
            let width = row["width"].as_f64().expect("width");
            let measured = measure_in(face, text).expect("built in");
            assert!(
                (measured - width).abs() < 1e-3,
                "face {face}, {text}: {measured} for {width}"
            );
        }

        // The serif's and the hand's lines about their ascent and descent
        for row in fixture["centrings"].as_array().expect("centrings") {
            let face = row["face"].as_u64().expect("face") as usize;

            if matches!(face & 3, FAMILY_SERIF | FAMILY_HAND) {
                let centring = row["centring"].as_f64().expect("centring");
                let own = lettering(face).expect("built in").centring;
                assert!((own - centring).abs() < 1e-3, "face {face}: {own}");
            }
        }
    }

    #[test]
    fn a_text_is_laid_out_in_its_font_and_line_height() {
        // Caveat is narrower than Inter, JetBrains Mono wider; 120 % of 14 is 16.8
        let lettered = |font: u8, line_height: u8| {
            layout_text(
                "Order service payment",
                1,
                160.0,
                400.0,
                SHAPE_RECTANGLE,
                0,
                TextFont::of(font, line_height, ""),
            )
            .expect("built in")
        };
        assert_eq!(lettered(font_of(3, 0), 0).lines.len(), 1);
        assert_eq!(lettered(font_of(2, 0), 0).lines.len(), 2);
        assert_eq!(lettered(font_of(0, 2), 120).line_height, 14.0 * 1.2);
        assert_eq!(lettered(font_of(0, 2), 120).face, 8);

        // A rich text's bold is 700 in its family, its mono JetBrains Mono at its weight
        let rows = layout_rich(
            "**bold**\n`mono`\nplain",
            1,
            300.0,
            400.0,
            SHAPE_RECTANGLE,
            0,
            TextFont::of(font_of(1, 2), 150, ""),
        )
        .expect("built in")
        .rows;
        let faces: Vec<usize> = rows.iter().map(|row| row.face).collect();
        assert_eq!(faces, vec![13, 10, 9]);
        assert!(rows.iter().all(|row| row.height == 21.0));

        // A frame's title is one line: no line height of its own
        let title = |line_height: u8| {
            layout_text(
                "Order",
                1,
                400.0,
                300.0,
                SHAPE_FRAME,
                0,
                TextFont::of(0, line_height, ""),
            )
        };
        assert_eq!(title(200), title(0));
    }

    // The texts' looks laid out as the page does (apps/web/test/board/text-looks-fixture.spec.ts, over
    // the same fixture): what hugs a text is as tall and as wide on both sides
    #[test]
    fn a_texts_looks_are_laid_out_as_the_fronts() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../packages/contracts/fixtures/text-looks.json"
        );
        let text = std::fs::read_to_string(path).expect("the fixture is committed");
        let cases: Vec<serde_json::Value> = serde_json::from_str(&text).expect("JSON");
        assert!(cases.len() > 10);
        // JetBrains Mono
        let mono = 2;

        for case in &cases {
            let words = |name: &str| case[name].as_str().expect("a text");
            let units = |name: &str| case[name].as_f64().expect("a number");
            let rich = case["rich"].as_bool().expect("a flag");
            let (size, shape) = (units("size") as u8, units("shape") as u8);
            let (width, height) = (units("width"), units("height"));
            let font = TextFont::of(mono, 0, words("style"));
            let (lines, offset): (Vec<String>, f64) = if rich {
                let layout = layout_rich(words("text"), size, width, height, shape, 0, font)
                    .expect("built in");
                let rows = layout.rows.iter().map(|row| row.text.clone()).collect();
                (rows, layout.offset_y)
            } else {
                let layout = layout_text(words("text"), size, width, height, shape, 0, font)
                    .expect("built in");
                (layout.lines, layout.offset_y)
            };
            let wanted: Vec<&str> = case["lines"]
                .as_array()
                .expect("lines")
                .iter()
                .map(|line| line.as_str().expect("a line"))
                .collect();
            assert_eq!(lines, wanted, "{case}");
            assert!((offset - units("offset")).abs() < 0.001, "{offset}: {case}");

            let lettered = Lettered {
                text: words("text"),
                size,
                shape,
                look: 0,
                rich,
                font,
            };
            assert_eq!(text_height(&lettered, width), Some(units("tall")), "{case}");
            assert_eq!(hugged_width(&lettered), Some(units("hug")), "{case}");
        }
    }

    #[test]
    fn a_formula_among_the_words_sits_on_their_line_and_wraps_whole() {
        let set = crate::formulas_set::set_text("Q = (a/b)/(c/d)", false);
        let run = applied_contracts::rich_text::write_run(&applied_contracts::rich_text::TextRun {
            id: 5,
            set: &set,
            text: "Q = (a/b)/(c/d)",
        });
        let laid = |text: &str, width: f64| {
            layout_rich(
                text,
                1,
                width,
                400.0,
                SHAPE_RECTANGLE,
                ALIGN_LEFT,
                TextFont::default(),
            )
            .expect("built in")
            .rows
        };
        let plain = laid("so, then", 900.0)[0].height;
        let rows = laid(&format!("so {run}, then"), 900.0);
        let runs = rows[0].runs.as_ref().expect("a formula");
        assert_eq!((rows.len(), runs.parts.len()), (1, 3));
        assert_eq!(runs.band, plain);
        assert!(runs.lead > 0.0 && rows[0].height > plain);

        let wrapped = laid(&format!("some words before it {run}"), 180.0);
        assert!(wrapped.len() > 1);
        assert_eq!(wrapped.iter().filter(|row| row.runs.is_some()).count(), 1);
    }

    #[test]
    fn every_letter_of_a_formula_is_in_its_font() {
        let maths = lettering(MATH_FACE).expect("the maths font");
        let set = read_set(&crate::formulas_set::set_text(
            "Q = vec(x) + sqrt((1/2)/(3/4)) A R_h^(2/3) + sum(alpha; k = 1..n)",
            false,
        ));
        assert!(set.letters.len() > 20);

        for letter in &set.letters {
            assert_ne!(
                maths.font.glyph_id(letter.code).0,
                0,
                "{:x}",
                letter.code as u32
            );
        }
    }
}
