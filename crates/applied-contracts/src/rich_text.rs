// A rich text (docs/specs/rich-text.md), read as packages/contracts/src/board.rich-text.ts reads
// it: a brick's text as a small Markdown, one style a line. A line is a title ("# "), a bullet
// ("- ") or a divider ("---" alone), and its text may be wrapped whole in `**…**` (bold), `__…__`
// (underlined), `~~…~~` (struck through), `_…_` (italic) and `` `…` `` (mono), nested in that order
// (docs/specs/inspector-looks.md, item 16); nothing else is read. The server lays the
// lines out for the portal thumbnails and draws their bars in the preview tiles, so it reads a text
// as the page does; the shared fixtures (packages/contracts/fixtures/rich-text.json) hold both
// sides to the same lines.
//
// A block that calculates (docs/specs/formulas.md, Storing) is written in three kinds of lines more: its
// name, its formula and its result, each marked by a character of Unicode's private use at its start,
// which nobody types, so every text made before reads as it did. Their words may be in a tone, a
// character of the same kind before them: a colour of the theme, up to the one that gives the line's own
// colour back. A tone has no width.
//
// A formula set as on paper (docs/specs/formulas-for-people.md, item 30) is one kind more: its letters and
// rules placed (set_formula.rs), then, after a mark of their own, the line as it was typed, which is its text
// for a search, a copy and a reader.

use crate::brick::SHAPE_FRAME;

/// A line drawn as typed, at the brick's size and alignment.
pub const LINE_PLAIN: u8 = 0;

/// A title: bold, one size up, centred ("# ").
pub const LINE_TITLE: u8 = 1;

/// A bullet: a "•" and a hanging indent ("- ").
pub const LINE_BULLET: u8 = 2;

/// A divider: a rule across the text box ("---" alone), with no text.
pub const LINE_DIVIDER: u8 = 3;

/// A block's name: bold.
pub const LINE_NAME: u8 = 4;

/// A block's formula: in grey, the names it reads in their tone.
pub const LINE_FORMULA: u8 = 5;

/// A block's result: bold, one size up.
pub const LINE_RESULT: u8 = 6;

/// A formula set as on paper.
pub const LINE_SET: u8 = 7;

/// The colour a formula's line is in, an index in BRICK_COLORS: grey.
pub const FORMULA_COLOR: u8 = 1;

// The markers of a block's lines, by kind from LINE_NAME
const BLOCK_MARKERS: [char; 4] = ['\u{E001}', '\u{E002}', '\u{E003}', '\u{E004}'];

/// What a formula set starts with in a text.
pub const SET_MARK: char = '\u{E004}';

// Between a formula's places and its text
const SET_TEXT: char = '\u{E005}';

// The tone that gives a line's own colour back; those after it are the theme's colours 1 to 7
const TONE: u32 = 0xE010;

/// tone
///
/// Args:    color: an index in BRICK_COLORS, 1 to 7; 0 for the line's own colour again
/// Returns: the character that gives the words after it that colour
pub fn tone(color: u8) -> char {
    char::from_u32(TONE + u32::from(color & 7)).unwrap_or('\u{E010}')
}

/// tone_of
///
/// Args:    c: a character of a rich line
/// Returns: the colour it gives what follows (0 for the line's own), None for a character drawn
pub fn tone_of(c: char) -> Option<u8> {
    (TONE..TONE + 8)
        .contains(&u32::from(c))
        .then(|| (u32::from(c) - TONE) as u8)
}

/// untoned
///
/// Args:    text: a rich line's
/// Returns: the characters it draws, its tones taken away
pub fn untoned(text: &str) -> String {
    text.chars().filter(|&c| tone_of(c).is_none()).collect()
}

/// has_rich_text
///
/// Args:    shape: a brick's
/// Returns: whether its text may be rich: a box's, a free text's and a frame's title may; a
/// stroke, an image and an icon have no text to style
pub fn has_rich_text(shape: u8) -> bool {
    shape <= SHAPE_FRAME
}

// The markers, as typed
const TITLE_MARKER: &str = "# ";
const BULLET_MARKER: &str = "- ";
const DIVIDER: &str = "---";
const BOLD: &str = "**";
const UNDERLINE: &str = "__";
const STRIKE: &str = "~~";
const ITALIC: &str = "_";
const MONO: &str = "`";

/// RichLine
///
/// Usage:  one line of a rich text: its kind (LINE_*), its faces and its text, the markers taken
/// away. A title is drawn bold whatever its `bold`, which only says how it is written.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RichLine {
    pub kind: u8,
    pub bold: bool,
    pub underline: bool,
    pub strike: bool,
    pub italic: bool,
    pub mono: bool,
    pub text: String,
    /// A formula's letters and rules (set_formula.rs), for LINE_SET alone.
    pub set: String,
}

/// parse_lines
///
/// Args:    text: a rich brick's text
/// Returns: its lines, one per '\n'-separated line ("" gives one plain empty line)
/// Purpose: what the thumbnails and the preview's bars draw a rich text from
pub fn parse_lines(text: &str) -> Vec<RichLine> {
    text.split('\n').map(parse_line).collect()
}

/// write_lines
///
/// Args:    lines: a rich text's lines
/// Returns: their text: each line's kind marker, then its `**`, `__`, `~~`, `_` and `` ` ``
/// wrappers in that order around a non-empty text, the lines joined by '\n'
/// Purpose: the gallery writes its rich bricks with it; write_lines(parse_lines(t)) is t for
/// every text
pub fn write_lines(lines: &[RichLine]) -> String {
    lines.iter().map(write_line).collect::<Vec<_>>().join("\n")
}

/// is_rich_marker
///
/// Args:    line: a line as typed
/// Returns: whether it starts with "# " or "- ", or is "---": typing it makes a brick rich
pub fn is_rich_marker(line: &str) -> bool {
    line.starts_with(TITLE_MARKER) || line.starts_with(BULLET_MARKER) || line == DIVIDER
}

/// rich_plain
///
/// Args:    text: a rich brick's text
/// Returns: the text with its markers taken away, each line's text alone (a divider an empty
/// line)
/// Purpose: what a search or a preview bar measures
pub fn rich_plain(text: &str) -> String {
    parse_lines(text)
        .into_iter()
        .map(|line| untoned(&line.text))
        .collect::<Vec<_>>()
        .join("\n")
}

// One line: its kind from its marker, then its wrappers peeled off from the outside in
fn parse_line(line: &str) -> RichLine {
    if line == DIVIDER {
        return RichLine {
            kind: LINE_DIVIDER,
            ..RichLine::default()
        };
    }

    // A block's lines are written by the server: nothing in them is a wrapper
    if let Some(first) = line.chars().next()
        && let Some(at) = BLOCK_MARKERS.iter().position(|&marker| marker == first)
    {
        let rest = &line[first.len_utf8()..];
        let kind = LINE_NAME + at as u8;
        let (set, text) = match rest.split_once(SET_TEXT) {
            Some((set, text)) if kind == LINE_SET => (set, text),
            _ => ("", rest),
        };

        return RichLine {
            kind,
            text: text.to_owned(),
            set: set.to_owned(),
            ..RichLine::default()
        };
    }

    let (kind, mut rest) = if let Some(rest) = line.strip_prefix(TITLE_MARKER) {
        (LINE_TITLE, rest)
    } else if let Some(rest) = line.strip_prefix(BULLET_MARKER) {
        (LINE_BULLET, rest)
    } else {
        (LINE_PLAIN, line)
    };
    let bold = peel(&mut rest, BOLD);
    // Two underscores before one: `___x___` is underlined and italic
    let underline = peel(&mut rest, UNDERLINE);
    let strike = peel(&mut rest, STRIKE);
    let italic = peel(&mut rest, ITALIC);
    let mono = peel(&mut rest, MONO);

    RichLine {
        kind,
        bold,
        underline,
        strike,
        italic,
        mono,
        text: rest.to_owned(),
        set: String::new(),
    }
}

// One line written back: a divider alone, else its marker and the wrappers of a non-empty text
fn write_line(line: &RichLine) -> String {
    if line.kind == LINE_DIVIDER {
        return DIVIDER.to_owned();
    }

    if (LINE_NAME..=LINE_SET).contains(&line.kind) {
        let marker = BLOCK_MARKERS[usize::from(line.kind - LINE_NAME)];

        return if line.kind == LINE_SET && !line.set.is_empty() {
            format!("{marker}{}{SET_TEXT}{}", line.set, line.text)
        } else {
            format!("{marker}{}", line.text)
        };
    }

    let mut text = line.text.clone();

    if !text.is_empty() {
        if line.mono {
            text = format!("{MONO}{text}{MONO}");
        }

        if line.italic {
            text = format!("{ITALIC}{text}{ITALIC}");
        }

        if line.strike {
            text = format!("{STRIKE}{text}{STRIKE}");
        }

        if line.underline {
            text = format!("{UNDERLINE}{text}{UNDERLINE}");
        }

        if line.bold {
            text = format!("{BOLD}{text}{BOLD}");
        }
    }

    match line.kind {
        LINE_TITLE => format!("{TITLE_MARKER}{text}"),
        LINE_BULLET => format!("{BULLET_MARKER}{text}"),
        _ => text,
    }
}

// Takes the marker off both ends when the text is wrapped whole in it, with one character inside
// at least, as the page asks ("****" is no bold line, but four asterisks)
fn peel(text: &mut &str, marker: &str) -> bool {
    let inside = text
        .strip_prefix(marker)
        .and_then(|rest| rest.strip_suffix(marker))
        .filter(|inside| !inside.is_empty());

    match inside {
        Some(inside) => {
            *text = inside;
            true
        }
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(kind: u8, bold: bool, italic: bool, mono: bool, text: &str) -> RichLine {
        RichLine {
            kind,
            bold,
            italic,
            mono,
            text: text.into(),
            ..RichLine::default()
        }
    }

    #[test]
    fn reads_each_kind_and_face() {
        assert_eq!(
            parse_lines("# **Order**\n---\n- `id: int`\n_pay()_\nplain"),
            vec![
                line(LINE_TITLE, true, false, false, "Order"),
                line(LINE_DIVIDER, false, false, false, ""),
                line(LINE_BULLET, false, false, true, "id: int"),
                line(LINE_PLAIN, false, true, false, "pay()"),
                line(LINE_PLAIN, false, false, false, "plain"),
            ]
        );
        assert_eq!(
            parse_lines("**_`all`_**"),
            vec![line(LINE_PLAIN, true, true, true, "all")]
        );
        assert_eq!(
            parse_lines("**__~~_`all`_~~__**\n___x___\n__x_"),
            vec![
                RichLine {
                    underline: true,
                    strike: true,
                    ..line(LINE_PLAIN, true, true, true, "all")
                },
                RichLine {
                    underline: true,
                    ..line(LINE_PLAIN, false, true, false, "x")
                },
                line(LINE_PLAIN, false, true, false, "_x"),
            ]
        );
        assert_eq!(parse_lines(""), vec![RichLine::default()]);
    }

    #[test]
    fn reads_a_formula_set_and_its_text() {
        let set = RichLine {
            kind: LINE_SET,
            text: "1/n A".into(),
            set: "\u{E100}\u{E120}n\u{E101}".into(),
            ..RichLine::default()
        };
        let text = write_lines(&[line(LINE_NAME, false, false, false, "Q"), set.clone()]);
        assert_eq!(parse_lines(&text)[1], set);
        assert_eq!(write_lines(&parse_lines(&text)), text);
        assert_eq!(rich_plain(&text), "Q\n1/n A");
    }

    #[test]
    fn keeps_what_is_not_a_marker_as_typed() {
        for text in ["a * b", "****", "**", "__", "``", "--- ", "-x", "#x", "**x"] {
            let lines = parse_lines(text);
            assert_eq!(lines[0].text, text, "{text}");
            assert_eq!(lines[0].kind, LINE_PLAIN, "{text}");
        }

        // A marker seen from both ends is not a wrapper of itself
        assert_eq!(
            parse_lines("***")[0],
            line(LINE_PLAIN, false, false, false, "***")
        );
        assert_eq!(
            parse_lines("_")[0],
            line(LINE_PLAIN, false, false, false, "_")
        );
    }

    #[test]
    fn writes_back_what_it_read() {
        for text in [
            "",
            "# Order\n---\n- `id`\n**_pay()_**",
            "# ",
            "- ",
            "a  ",
            "**x**",
            "**_**",
            "__Total__\n~~old~~\n____\n_____\n~~~~",
            "`_x_`",
            "--- \n-x\n****",
        ] {
            assert_eq!(write_lines(&parse_lines(text)), text);
        }

        // An empty bold line is an empty line; a divider has no text
        assert_eq!(write_lines(&[line(LINE_PLAIN, true, true, true, "")]), "");
        assert_eq!(
            write_lines(&[line(LINE_DIVIDER, true, false, false, "x")]),
            "---"
        );
    }

    #[test]
    fn says_which_lines_make_a_brick_rich_and_what_they_read() {
        assert!(is_rich_marker("# Order"));
        assert!(is_rich_marker("- item"));
        assert!(is_rich_marker("---"));
        assert!(!is_rich_marker("--- "));
        assert!(!is_rich_marker("-x"));
        assert!(!is_rich_marker("**bold**"));
        assert_eq!(rich_plain("# **Order**\n---\n- `id`"), "Order\n\nid");
    }
}
