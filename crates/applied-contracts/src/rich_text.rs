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
//
// A formula among the words of any line (the same spec, items 35 and 36) is one run of it: a mark, the number of
// the formula on the server, its places, the mark before its text, the text, and a mark that ends it. It counts for
// one letter: it is wrapped, cut, copied and deleted whole.
//
// A checkbox ("- [ ] ", "- [x] " once ticked) is a kind of line more, and a link among the words a run too
// (docs/specs/one-simple-app.md, items 23 to 25): to a page, an object or a value by its id, or to a web address.
// The words kept in a link to an id are those it was last drawn with, which the server writes again (text_links.rs).

use std::borrow::Cow;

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

/// A plot (plot.rs), which fills its block.
pub const LINE_PLOT: u8 = 8;

/// A line to do: an empty square and a hanging indent ("- [ ] ").
pub const LINE_TODO: u8 = 9;

/// One done: its square ticked, its words in grey ("- [x] ").
pub const LINE_DONE: u8 = 10;

/// The colour a formula's line is in, an index in BRICK_COLORS: grey.
pub const FORMULA_COLOR: u8 = 1;

// The markers of a block's lines, by kind from LINE_NAME
const BLOCK_MARKERS: [char; 5] = ['\u{E001}', '\u{E002}', '\u{E003}', '\u{E004}', PLOT_MARK];

/// What a plot starts with in a text.
pub const PLOT_MARK: char = '\u{E008}';

/// What a formula set starts with in a text.
pub const SET_MARK: char = '\u{E004}';

// Between a formula's places and its text
const SET_TEXT: char = '\u{E005}';

/// What a formula among the words starts with, and what ends it.
pub const RUN_MARK: char = '\u{E006}';
const RUN_END: char = '\u{E007}';

// The characters that write a run's number: the first of them, how many there are, and how many a run has
const NUMBER: u32 = 0xE100;
const NUMBERS: i64 = 4096;
const DIGITS: usize = 3;

/// How many formulas' numbers a text can write: a run's is under it.
pub const RUN_IDS: i64 = NUMBERS * NUMBERS * NUMBERS;

/// TextRun
///
/// Usage:  a formula among the words of a line: its number on the server, its letters and rules
///         (set_formula.rs) and what it reads as, typed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TextRun<'a> {
    pub id: i64,
    pub set: &'a str,
    pub text: &'a str,
}

/// What the places of a run start with when it is a link, then a letter for what it leads to.
pub const LINK_MARK: char = '\u{E009}';

// After the letter, once what it led to was deleted
const GONE: &str = "-";

/// LinkKind
///
/// Usage:  what a link among the words leads to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LinkKind {
    Page,
    Object,
    Value,
    Web,
}

impl LinkKind {
    fn letter(self) -> char {
        match self {
            Self::Page => 'p',
            Self::Object => 'o',
            Self::Value => 'v',
            Self::Web => 'w',
        }
    }
}

/// TextLink
///
/// Usage:  a link among the words of a line: the id of what it leads to (0 for a web address, in `url`), whether it
///         was deleted, and the words it shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TextLink<'a> {
    pub kind: LinkKind,
    pub id: i64,
    pub url: &'a str,
    pub gone: bool,
    pub text: &'a str,
}

/// RunPart
///
/// Usage:  a part of a line: words, or a formula or a link among them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RunPart<'a> {
    Words(&'a str),
    Run(TextRun<'a>),
    Link(TextLink<'a>),
}

// A run read as the link it is, or the formula
fn part_of(run: TextRun<'_>) -> RunPart<'_> {
    let link = run.set.strip_prefix(LINK_MARK).and_then(|places| {
        let kind = [
            LinkKind::Page,
            LinkKind::Object,
            LinkKind::Value,
            LinkKind::Web,
        ]
        .into_iter()
        .find(|kind| places.starts_with(kind.letter()))?;
        let rest = &places[1..];
        let web = kind == LinkKind::Web;

        Some(TextLink {
            kind,
            id: run.id,
            url: if web { rest } else { "" },
            gone: !web && rest == GONE,
            text: run.text,
        })
    });

    match link {
        Some(link) => RunPart::Link(link),
        None => RunPart::Run(run),
    }
}

/// write_link
///
/// Args:    link: one among the words
/// Returns: it as a text holds it, which split_runs reads back: its words on one line, with none of the characters
///          that mark
pub fn write_link(link: &TextLink<'_>) -> String {
    let end = match link.kind {
        LinkKind::Web => link.url,
        _ if link.gone => GONE,
        _ => "",
    };
    let words = link.text.replace(
        |c: char| c == '\n' || ('\u{E000}'..='\u{F8FF}').contains(&c),
        " ",
    );

    write_run(&TextRun {
        id: link.id,
        set: &format!("{LINK_MARK}{}{end}", link.kind.letter()),
        text: &words,
    })
}

/// is_web_address
///
/// Args:    text: words
/// Returns: whether they are one web address, http or https alone
pub fn is_web_address(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    let host = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"));

    host.is_some_and(|host| host.starts_with(|c: char| c.is_alphanumeric() || c == '['))
        && !text.contains(|c: char| c.is_whitespace() || ('\u{E000}'..='\u{F8FF}').contains(&c))
}

// The most letters an address shows
const ADDRESS_SHOWN: usize = 48;

/// link_words
///
/// Args:    link: one among the words
/// Returns: the words it is drawn with: its own; an address that was not given any is shown without its "https://",
///          and cut
pub fn link_words(link: &TextLink<'_>) -> String {
    if link.kind != LinkKind::Web || link.text != link.url {
        return link.text.to_owned();
    }

    let mut bare = link.text;

    for start in ["https://", "http://", "www."] {
        if bare
            .get(..start.len())
            .is_some_and(|first| first.eq_ignore_ascii_case(start))
        {
            bare = &bare[start.len()..];
        }
    }

    let bare = bare.strip_suffix('/').unwrap_or(bare);

    if bare.chars().count() > ADDRESS_SHOWN {
        let cut: String = bare.chars().take(ADDRESS_SHOWN - 1).collect();
        format!("{cut}…")
    } else {
        bare.to_owned()
    }
}

// The run a text starts with, and where it ends
fn read_run(text: &str) -> Option<(TextRun<'_>, usize)> {
    let inside = text.strip_prefix(RUN_MARK)?;
    let end = inside.find([RUN_END, RUN_MARK])?;

    if !inside[end..].starts_with(RUN_END) {
        return None;
    }

    let (places, typed) = inside[..end].split_once(SET_TEXT)?;
    let mut id = 0;
    let mut rest = places.chars();

    for _ in 0..DIGITS {
        let digit = i64::from(u32::from(rest.next()?)) - i64::from(NUMBER);

        if !(0..NUMBERS).contains(&digit) {
            return None;
        }

        id = id * NUMBERS + digit;
    }

    let run = TextRun {
        id,
        set: rest.as_str(),
        text: typed,
    };

    Some((run, RUN_MARK.len_utf8() + end + RUN_END.len_utf8()))
}

/// split_runs
///
/// Args:    text: a line's, or several lines'
/// Returns: its words and its formulas, in their order, no words empty
pub fn split_runs(text: &str) -> Vec<RunPart<'_>> {
    let mut parts = Vec::new();
    let mut from = 0;
    let mut at = 0;

    while let Some(found) = text[at..].find(RUN_MARK) {
        at += found;

        match read_run(&text[at..]) {
            Some((run, long)) => {
                if at > from {
                    parts.push(RunPart::Words(&text[from..at]));
                }

                parts.push(part_of(run));
                at += long;
                from = at;
            }
            None => at += RUN_MARK.len_utf8(),
        }
    }

    if from < text.len() {
        parts.push(RunPart::Words(&text[from..]));
    }

    parts
}

/// write_run
///
/// Args:    run: a formula among the words
/// Returns: it as a text holds it, which split_runs reads back
pub fn write_run(run: &TextRun<'_>) -> String {
    let number: String = [NUMBERS * NUMBERS, NUMBERS, 1]
        .iter()
        .filter_map(|unit| char::from_u32(NUMBER + (run.id / unit % NUMBERS) as u32))
        .collect();

    format!(
        "{RUN_MARK}{number}{}{SET_TEXT}{}{RUN_END}",
        run.set, run.text
    )
}

/// without_runs
///
/// Args:    text: a text
/// Returns: it with each formula among its words as it is typed
pub fn without_runs(text: &str) -> Cow<'_, str> {
    if !text.contains(RUN_MARK) {
        return Cow::Borrowed(text);
    }

    Cow::Owned(
        split_runs(text)
            .iter()
            .map(|part| match part {
                RunPart::Words(words) => *words,
                RunPart::Run(run) => run.text,
                RunPart::Link(link) => link.text,
            })
            .collect(),
    )
}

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
/// Returns: the characters it draws, its tones taken away, a formula among them as it is typed
pub fn untoned(text: &str) -> String {
    without_runs(text)
        .chars()
        .filter(|&c| tone_of(c).is_none())
        .collect()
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
const TODO_MARKER: &str = "- [ ] ";
const DONE_MARKER: &str = "- [x] ";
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
    /// A formula's letters and rules (set_formula.rs) for LINE_SET, a plot's points (plot.rs) for LINE_PLOT.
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
            _ if kind == LINE_PLOT => (rest, ""),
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
    } else if let Some(rest) = line.strip_prefix(TODO_MARKER) {
        (LINE_TODO, rest)
    } else if let Some(rest) = line.strip_prefix(DONE_MARKER) {
        (LINE_DONE, rest)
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

    if (LINE_NAME..=LINE_PLOT).contains(&line.kind) {
        let marker = BLOCK_MARKERS[usize::from(line.kind - LINE_NAME)];

        return if line.kind == LINE_SET && !line.set.is_empty() {
            format!("{marker}{}{SET_TEXT}{}", line.set, line.text)
        } else {
            format!("{marker}{}{}", line.set, line.text)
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
        LINE_TODO => format!("{TODO_MARKER}{text}"),
        LINE_DONE => format!("{DONE_MARKER}{text}"),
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
