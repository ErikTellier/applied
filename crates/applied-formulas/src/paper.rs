// A formula read as it is set on paper (docs/specs/formulas-for-people.md, items 30 to 33): its fractions,
// powers, roots, indices and signs, each with its place in the line typed. Unlike the readers that
// calculate (parse.rs, typed.rs) it never fails: what is missing is an empty square, what is not known is
// drawn as it was typed, so that the formula set follows each key. The numbers with their units and the names
// are read by those readers themselves, so that what is seen is what is calculated.
//
// It also says whether a formula holds a sign that has no value, which makes it a formula only written.

use crate::lex::{BRICK_PIECE, PIECE, Token, piece_at, primes_at, token};
use crate::names::{Names, Place};
use crate::parse::is_keyword;
use crate::typed::{GREEK, Typing};

// How deep parts are put one in another; past it what is typed is drawn letter by letter
const MAX_DEPTH: usize = 40;

/// How the letters of a run are drawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Face {
    /// A letter that stands for a value.
    Slanted,
    /// A number, a function, a unit.
    Upright,
}

/// What a sign does, which says the space around it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Does {
    /// + between two values.
    Joins,
    /// A minus before a value, a "!" after it.
    Holds,
    /// = and the like.
    Relates,
    /// ; between values.
    Parts,
}

/// The large signs, which take bounds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Large {
    Sum,
    Product,
    Integral,
    Limit,
}

/// What is drawn over a letter.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Over {
    Arrow,
    Hat,
    Dot,
}

/// A part of a formula set.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Set {
    Run(String, Face),
    /// A name of several letters, beside which a product keeps its sign.
    Word(String),
    Sign(String, Does),
    /// Words between double quotes, and `and`, `or`, `not`.
    Says(String),
    Row(Vec<Part>),
    Fraction(Box<Part>, Box<Part>),
    /// A value, what is under its foot, what is above it.
    Scripts(Box<Part>, Option<Box<Part>>, Option<Box<Part>>),
    Root(Box<Part>),
    /// What is in brackets: ( [ or |.
    Fence(char, Box<Part>),
    Accent(Over, Box<Part>),
    /// A large sign, its lower and upper bounds.
    Large(Large, Option<Box<Part>>, Option<Box<Part>>),
    /// A part not typed yet.
    Missing,
}

/// A part, and where it is in the line typed.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Part {
    pub set: Set,
    pub start: usize,
    pub end: usize,
}

/// Paper
///
/// Usage:  a formula read to be set: its lines, whether it holds a sign without a value, and how many times it
///         says in a row that one thing is another, "a = b = c": two tests joined by "and" say it once each.
pub(crate) struct Paper {
    pub lines: Vec<Part>,
    pub signs: bool,
    pub relations: usize,
}

fn part(set: Set, start: usize, end: usize) -> Part {
    Part { set, start, end }
}

fn slanted(letter: impl Into<String>) -> Set {
    Set::Run(letter.into(), Face::Slanted)
}

fn upright(text: impl Into<String>) -> Set {
    Set::Run(text.into(), Face::Upright)
}

// The sign a relation is drawn as, how many characters were typed for it, and whether it has no value
fn relation(chars: &[char], at: usize) -> Option<(&'static str, usize, bool)> {
    let next = chars.get(at + 1).copied();

    Some(match (*chars.get(at)?, next) {
        ('<', Some('=')) => ("≤", 2, false),
        ('<', Some('>')) | ('!', Some('=')) => ("≠", 2, false),
        ('>', Some('=')) => ("≥", 2, false),
        ('=', Some('=')) => ("=", 2, false),
        ('=', Some('>')) => ("⇒", 2, true),
        ('-', Some('>')) => ("→", 2, true),
        ('⇒', _) => ("⇒", 1, true),
        ('→', _) => ("→", 1, true),
        ('≈', _) => ("≈", 1, true),
        ('∈', _) => ("∈", 1, true),
        ('<', _) => ("<", 1, false),
        ('>', _) => (">", 1, false),
        ('=', _) => ("=", 1, false),
        ('≤', _) => ("≤", 1, false),
        ('≥', _) => ("≥", 1, false),
        ('≠', _) => ("≠", 1, false),
        _ => return None,
    })
}

/// read
///
/// Args:    text: a formula, as typed or as it is shown; names, here: the project's, and where it is
/// Returns: it read to be set, whatever it holds
pub(crate) fn read(text: &str, names: &Names, here: &Place) -> Paper {
    let chars: Vec<char> = text.chars().collect();
    let mut reader = PaperReader {
        chars: &chars,
        typing: Typing { names, here },
        at: 0,
        depth: 0,
        brackets: 0,
        bars: 0,
        ranges: 0,
        unranged: Vec::new(),
        signs: false,
        chain: 0,
        relations: 0,
    };
    let mut lines = Vec::new();

    loop {
        lines.push(reader.row(&[]));

        if reader.at >= chars.len() {
            break;
        }

        // The line break, on which alone a row without stops ends
        reader.at += 1;
    }

    Paper {
        lines,
        signs: reader.signs,
        relations: reader.relations,
    }
}

struct PaperReader<'a> {
    chars: &'a [char],
    typing: Typing<'a>,
    at: usize,
    depth: usize,
    /// The brackets opened around, in which a line break is a space.
    brackets: usize,
    bars: usize,
    /// The ranges around, in which ".." ends the first bound.
    ranges: usize,
    /// Where brackets were read as a value and its range, and were not: read again for what they are, those
    /// in them are not tried once more, or the time would double at each level.
    unranged: Vec<usize>,
    signs: bool,
    /// The relations since the last and, or, not: two tests joined are not one thing said twice.
    chain: usize,
    /// The most there were.
    relations: usize,
}

impl PaperReader<'_> {
    fn char(&self) -> Option<char> {
        self.chars.get(self.at).copied()
    }

    fn skip(&mut self) {
        while self
            .char()
            .is_some_and(|c| c.is_whitespace() && (c != '\n' || self.brackets > 0))
        {
            self.at += 1;
        }
    }

    fn through(&self) -> bool {
        self.char() == Some('.') && self.chars.get(self.at + 1) == Some(&'.')
    }

    // The word at a place, when one starts there
    fn word_at(&self, at: usize) -> Option<(String, usize)> {
        match token(self.chars, at) {
            (Token::Word(word), start, end) if start == at => Some((word, end)),
            _ => None,
        }
    }

    fn keyword(&self) -> Option<(String, usize)> {
        self.word_at(self.at)
            .map(|(word, end)| {
                let loud = matches!(word.as_str(), "AND" | "OR" | "NOT") && !self.knows(&word);
                (if loud { word.to_lowercase() } else { word }, end)
            })
            .filter(|(word, _)| is_keyword(word))
    }

    fn knows(&self, word: &str) -> bool {
        self.typing
            .names
            .knows(&[word.to_owned()], self.typing.here)
    }

    fn missing(&self) -> Part {
        part(Set::Missing, self.at, self.at)
    }

    // Values and signs up to one of `stops`, or the end of the line
    fn row(&mut self, stops: &[char]) -> Part {
        let from = self.at;
        let mut parts: Vec<Part> = Vec::new();
        // Whether a value is expected: not at the start of a line, which may go on from the last
        let mut waits = !stops.is_empty() || self.at == 0;

        loop {
            self.skip();
            let start = self.at;
            let Some(c) = self.char() else { break };

            if c == '\n' || stops.contains(&c) || (self.ranges > 0 && self.through()) {
                break;
            }

            if let Some((drawn, typed, unsaid)) = relation(self.chars, start) {
                // A line that starts with one goes on from the last
                if waits && !(parts.is_empty() && stops.is_empty() && from > 0) {
                    parts.push(self.missing());
                }

                self.signs |= unsaid;
                self.chain += usize::from(self.brackets == 0);
                self.relations = self.relations.max(self.chain);
                self.at += typed;
                parts.push(part(
                    Set::Sign(drawn.to_owned(), Does::Relates),
                    start,
                    self.at,
                ));
                waits = true;
                continue;
            }

            if matches!(c, ',' | ';') {
                if waits {
                    parts.push(self.missing());
                }

                self.at += 1;
                parts.push(part(Set::Sign(c.to_string(), Does::Parts), start, self.at));
                waits = true;
                continue;
            }

            if self.through() {
                self.at += 2;
                parts.push(part(
                    Set::Sign("..".to_owned(), Does::Holds),
                    start,
                    self.at,
                ));
                continue;
            }

            if let Some((drawn, typed)) = self.plus() {
                // A line that starts with one goes on from the last
                let before = !waits && (!parts.is_empty() || from > 0);

                if waits && drawn != "−" && parts.last().is_some_and(|last| joins(&last.set)) {
                    parts.push(self.missing());
                }

                self.at += typed;
                parts.push(part(
                    Set::Sign(drawn, if before { Does::Joins } else { Does::Holds }),
                    start,
                    self.at,
                ));
                waits = true;
                continue;
            }

            if let Some((word, end)) = self.keyword() {
                if waits && word != "not" {
                    parts.push(self.missing());
                }

                if self.brackets == 0 {
                    self.chain = 0;
                }

                self.at = end;
                parts.push(part(Set::Says(word), start, end));
                waits = true;
                continue;
            }

            if matches!(c, ')' | ']' | '}') || (c == '|' && self.bars > 0) {
                if !stops.is_empty() {
                    break;
                }

                // It closes nothing: drawn where it is
                self.at += 1;
                parts.push(part(upright(c), start, self.at));
                waits = false;
                continue;
            }

            self.product(&mut parts);
            waits = false;
            // Nothing read is never read again
            self.at = self.at.max(start + 1);
        }

        if waits && self.char() != Some('\n') {
            parts.push(self.missing());
        }

        one_or_row(parts, from, self.at)
    }

    // A plus or a minus, as it is drawn, and how many characters were typed for it
    fn plus(&mut self) -> Option<(String, usize)> {
        let (sign, typed) = match (self.char()?, self.chars.get(self.at + 1)) {
            ('+', Some('-')) => ("±", 2),
            ('±', _) => ("±", 1),
            ('+', _) => ("+", 1),
            ('-' | '−' | '–', _) => ("−", 1),
            _ => return None,
        };
        self.signs |= sign == "±";
        Some((sign.to_owned(), typed))
    }

    // Values multiplied and divided, from the left, written after what a row holds already
    fn product(&mut self, out: &mut Vec<Part>) {
        let from = self.at;
        let mut held = if matches!(self.char(), Some('*' | '/' | '×' | '·' | '⋅' | '÷')) {
            vec![self.missing()]
        } else {
            vec![self.tight()]
        };

        loop {
            let back = self.at;
            self.skip();
            let start = self.at;

            match self.char() {
                Some(c @ ('*' | '×' | '·' | '⋅')) => {
                    self.at += 1;
                    let right = self.value();
                    let dot = matches!(c, '·' | '⋅');

                    if dot || c == '×' || needs_times(held.last(), &right) {
                        held.push(part(
                            Set::Sign(if dot { "⋅" } else { "×" }.to_owned(), Does::Joins),
                            start,
                            start + 1,
                        ));
                    }

                    held.push(right);
                }
                Some('/' | '÷') => {
                    self.at += 1;
                    let under = self.value();
                    let over = one_or_row(std::mem::take(&mut held), from, start);
                    self.signs |= self.slope(&over, &under);
                    held.push(part(
                        Set::Fraction(Box::new(bare(over)), Box::new(bare(under))),
                        from,
                        self.at,
                    ));
                }
                _ if self.starts_value() => held.push(self.tight()),
                _ => {
                    self.at = back;
                    break;
                }
            }
        }

        out.append(&mut held);
    }

    // "d/dx", "dh/dl": a slope, which has no value, when neither is a name
    fn slope(&self, over: &Part, under: &Part) -> bool {
        let small = |part: &Part, least: usize| {
            let text: String = self.chars[part.start..part.end].iter().collect();
            let text = text.trim();
            let count = text.chars().count();
            text.starts_with('d')
                && (least..=2).contains(&count)
                && text.chars().all(char::is_alphabetic)
                && !self.knows(text)
        };

        small(over, 1) && small(under, 2)
    }

    // A value where one is expected, after a sign
    fn value(&mut self) -> Part {
        self.skip();

        if self.depth < MAX_DEPTH
            && relation(self.chars, self.at).is_none()
            && let Some((sign, typed)) = self.plus()
        {
            let start = self.at;
            self.at += typed;
            self.depth += 1;
            let of = self.value();
            self.depth -= 1;
            let end = of.end;
            return part(
                Set::Row(vec![
                    part(Set::Sign(sign, Does::Holds), start, start + typed),
                    of,
                ]),
                start,
                end,
            );
        }

        if self.starts_value() {
            self.tight()
        } else {
            self.missing()
        }
    }

    fn starts_value(&self) -> bool {
        let Some(c) = self.char() else { return false };

        !(c.is_whitespace()
            || matches!(
                c,
                '+' | '-'
                    | '−'
                    | '–'
                    | '±'
                    | '*'
                    | '×'
                    | '·'
                    | '⋅'
                    | '/'
                    | '÷'
                    | ','
                    | ';'
                    | ')'
                    | ']'
                    | '}'
                    | '^'
                    | '!'
            )
            || (c == '|' && self.bars > 0)
            || self.through()
            || relation(self.chars, self.at).is_some()
            || self.keyword().is_some())
    }

    // Values written with no space between: 2g, (a + b)(a - b)
    fn tight(&mut self) -> Part {
        let from = self.at;
        let mut held = vec![self.power()];

        while self.at > from && self.starts_value() {
            held.push(self.power());
        }

        one_or_row(held, from, self.at)
    }

    // A value, and what is above it or after it: n!, x², R^(2/3)
    fn power(&mut self) -> Part {
        let from = self.at;
        let mut base = self.atom();

        loop {
            match self.char() {
                Some('!') if self.chars.get(self.at + 1) != Some(&'=') => {
                    self.at += 1;
                    let sign = part(Set::Sign("!".to_owned(), Does::Holds), self.at - 1, self.at);
                    base = part(Set::Row(vec![base, sign]), from, self.at);
                }
                Some('^') if self.depth < MAX_DEPTH => {
                    self.at += 1;
                    self.depth += 1;
                    let over = self.exponent();
                    self.depth -= 1;
                    base = raise(base, over, from, self.at);
                }
                _ => {
                    let (Token::Raised(power), start, end) = token(self.chars, self.at) else {
                        return base;
                    };

                    if start != self.at {
                        return base;
                    }

                    self.at = end;
                    let over = part(upright(power.to_string()), start, end);
                    base = raise(base, over, from, end);
                }
            }
        }
    }

    fn exponent(&mut self) -> Part {
        self.skip();
        let start = self.at;

        if let Some((sign, typed)) = self.plus() {
            self.at += typed;
            let of = self.power_or_missing();
            return part(
                Set::Row(vec![
                    part(Set::Sign(sign, Does::Holds), start, start + typed),
                    of,
                ]),
                start,
                self.at,
            );
        }

        bare(self.power_or_missing())
    }

    fn power_or_missing(&mut self) -> Part {
        if self.starts_value() {
            self.power()
        } else {
            self.missing()
        }
    }

    // What is in brackets, the closing one read when it is there
    fn inside(&mut self, stops: &[char]) -> Part {
        self.depth += 1;
        self.brackets += 1;
        let inner = self.row(stops);
        self.brackets -= 1;
        self.depth -= 1;

        if self.char().is_some_and(|c| stops.contains(&c)) {
            self.at += 1;
        }

        inner
    }

    // The same, apart from the bars and the ranges around
    fn bracket(&mut self, stops: &[char]) -> Part {
        let bars = std::mem::take(&mut self.bars);
        let ranges = std::mem::take(&mut self.ranges);
        let inner = self.inside(stops);
        self.bars = bars;
        self.ranges = ranges;
        inner
    }

    // A value, with the primes of a function right after its name: f'(x)
    fn atom(&mut self) -> Part {
        let start = self.at;
        let of = self.bare_atom();
        let named = self.chars.get(start).is_some_and(|c| {
            c.is_alphabetic() || matches!(*c, '_' | '\'' | PIECE | BRICK_PIECE)
        }) && self.at > start
            // Not after vec(u), nor a "'" that quotes nothing
            && self.chars.get(self.at - 1).is_some_and(|c| {
                c.is_alphanumeric() || matches!(*c, '_' | PIECE) || (*c == '\'' && self.at > start + 1)
            });

        if !named {
            return of;
        }

        let (primes, end) = primes_at(self.chars, self.at);

        if primes == 0 {
            return of;
        }

        let sign = part(
            Set::Sign("′".repeat(usize::from(primes)), Does::Holds),
            self.at,
            end,
        );
        self.at = end;
        part(Set::Row(vec![of, sign]), start, end)
    }

    fn bare_atom(&mut self) -> Part {
        let start = self.at;
        let Some(c) = self.char() else {
            return self.missing();
        };

        if self.depth >= MAX_DEPTH {
            self.at += 1;
            return part(upright(c), start, self.at);
        }

        let set = match c {
            '0'..='9' => return self.number(),
            '"' => {
                let length = self.chars[start + 1..].iter().position(|c| *c == '"');
                let end = length.map_or(self.chars.len(), |length| start + 1 + length);
                self.at = (end + 1).min(self.chars.len());
                self.signs = true;
                Set::Says(self.chars[start + 1..end].iter().collect())
            }
            '(' => {
                self.at += 1;
                Set::Fence(c, Box::new(self.bracket(&[')', ']'])))
            }
            '[' => {
                self.at += 1;
                let list = Set::Fence(c, Box::new(self.bracket(&[')', ']'])));
                return self.with_unit(part(list, start, self.at), start);
            }
            '|' => {
                self.at += 1;
                self.bars += 1;
                let inner = self.inside(&['|', ')']);
                self.bars -= 1;
                Set::Fence('|', Box::new(inner))
            }
            '√' => {
                self.at += 1;
                self.depth += 1;
                let of = self.power_or_missing();
                self.depth -= 1;
                Set::Root(Box::new(bare(of)))
            }
            '∞' => {
                self.at += 1;
                self.signs = true;
                upright("∞")
            }
            '∂' | '∇' => {
                self.at += 1;
                return self.before(&c.to_string(), start);
            }
            '∫' | '∑' | '∏' => {
                self.at += 1;
                let sign = match c {
                    '∫' => Large::Integral,
                    '∑' => Large::Sum,
                    _ => Large::Product,
                };
                return self.large(sign, start);
            }
            PIECE | BRICK_PIECE => {
                let Some((_, _, shown, end)) = piece_at(self.chars, start) else {
                    self.at += 1;
                    return part(upright(""), start, self.at);
                };
                let text: String = self.chars[shown..end - 1].iter().collect();
                self.at = end;

                if text.starts_with(|c: char| c.is_ascii_digit() || c == '-') {
                    upright(text.replace('-', "−"))
                } else {
                    return name(&text, start, end);
                }
            }
            '\'' => match token(self.chars, start) {
                (Token::Quoted(text), _, end) => {
                    self.at = end;
                    Set::Word(text)
                }
                _ => {
                    self.at += 1;
                    upright("′")
                }
            },
            _ if c.is_alphabetic() || c == '_' => return self.word(),
            _ => {
                self.at += 1;
                upright(c)
            }
        };

        part(set, start, self.at)
    }

    // A number with its thousands, its unit or its percent sign, read as it is to calculate
    fn number(&mut self) -> Part {
        let start = self.at;
        let (figures, end) = self
            .typing
            .number(self.chars, start, usize::from(self.brackets > 0));
        let number: String = self.chars[start..figures].iter().collect();
        let unit: String = self.chars[figures..end].iter().collect();
        let unit = unit.trim();
        self.at = end;

        // 1.5e-7 is 1.5 × 10⁻⁷
        let mut held = vec![match number.find(['e', 'E']) {
            Some(at) => {
                let power = number[at + 1..].trim_start_matches('+').replace('-', "−");
                let ten = part(
                    upright(format!("{} × 10", &number[..at])),
                    start,
                    start + at,
                );
                let power = part(upright(power), start + at + 1, figures);
                raise(ten, power, start, figures)
            }
            None => part(upright(number), start, figures),
        }];

        if !unit.is_empty() {
            let gap = if unit == "°" { "" } else { "\u{2009}" };
            held.push(part(upright(format!("{gap}{unit}")), figures, end));
        }

        one_or_row(held, start, end)
    }

    // A list, then its unit upright as a number's
    fn with_unit(&mut self, list: Part, start: usize) -> Part {
        let closed = self.at;
        let end = self
            .typing
            .list(self.chars, start, usize::from(self.brackets > 0));
        let unit: String = self
            .chars
            .get(closed..end)
            .unwrap_or_default()
            .iter()
            .collect();
        let unit = unit.trim();

        if unit.is_empty() {
            return list;
        }

        self.at = end;
        let gap = if unit == "°" { "" } else { "\u{2009}" };
        let unit = part(upright(format!("{gap}{unit}")), closed, end);
        part(Set::Row(vec![list, unit]), start, end)
    }

    // ∂f, ∇f: the sign, then what it is of
    fn before(&mut self, sign: &str, start: usize) -> Part {
        self.signs = true;
        let mut own = part(upright(sign), start, self.at);

        // "partial^2 u"
        if self.char() == Some('^') && self.depth < MAX_DEPTH {
            self.at += 1;
            self.depth += 1;
            let over = self.exponent();
            self.depth -= 1;
            own = raise(own, over, start, self.at);
        }

        let typed = self.at;
        self.skip();
        let mut held = vec![own];

        if self.starts_value() && self.depth < MAX_DEPTH {
            self.depth += 1;
            held.push(self.power());
            self.depth -= 1;
        } else {
            self.at = typed;
        }

        one_or_row(held, start, self.at)
    }

    // A large sign with the bounds written as an index and a power: sum_(k = 1)^n
    fn large(&mut self, sign: Large, start: usize) -> Part {
        self.signs = true;
        let (mut low, mut high) = (None, None);

        while self.depth < MAX_DEPTH {
            let under = match self.char() {
                Some('_') if low.is_none() => true,
                Some('^') if high.is_none() => false,
                _ => break,
            };
            self.at += 1;
            self.depth += 1;
            // "int_a^b": one value each, the power being the other bound
            let of = if self.starts_value() {
                self.atom()
            } else {
                self.missing()
            };
            self.depth -= 1;
            *(if under { &mut low } else { &mut high }) = Some(Box::new(bare(of)));
        }

        part(Set::Large(sign, low, high), start, self.at)
    }

    // A word: a function and what it is of, a sign by its name, or a name
    fn word(&mut self) -> Part {
        let start = self.at;
        let Some((word, end)) = self.word_at(start) else {
            self.at += 1;
            return part(upright("_"), start, self.at);
        };
        let plain = word.to_lowercase();
        // A constant of the algebra, not a line's name
        let known = plain != "infinity" && self.knows(&word);
        let opens = self.chars.get(end) == Some(&'(');
        let head = plain.split('_').next().unwrap_or("").to_owned();
        let sign = match head.as_str() {
            "sum" => Some(Large::Sum),
            "prod" => Some(Large::Product),
            "int" => Some(Large::Integral),
            "lim" => Some(Large::Limit),
            _ => None,
        };

        // "sum_(k = 1)^n", "int_a^b", "int f dx": the index is the sign's lower bound
        if let Some(sign) = sign.filter(|_| !known && (!opens || plain.contains('_'))) {
            self.at = start + head.chars().count();
            return self.large(sign, start);
        }

        if !known && plain == "lim" {
            return self.call("lim", start, end, end);
        }

        if let Some((called, name_end, open)) = self.typing.called(self.chars, start) {
            let name = if plain == "int" { "int" } else { called };
            return self.call(name, start, name_end, open);
        }

        if !known {
            if let Some(found) = self.sign_word(&plain, start, end, opens) {
                return found;
            }

            // "dx": a small step of x
            let mut letters = word.chars();

            if let (Some('d'), Some(step), None) = (letters.next(), letters.next(), letters.next())
                && step.is_alphabetic()
            {
                self.at = end;
                return part(slanted(format!("d{step}")), start, end);
            }
        }

        let (parts, end) = self
            .typing
            .name(self.chars, start)
            .unwrap_or((vec![word], end));
        self.at = end.max(start + 1);
        let text = parts.join(".");

        // "x_(i + 1)": the index is in brackets
        if text.ends_with('_') && text.chars().count() > 1 && self.char() == Some('(') {
            self.signs = true;
            self.at += 1;
            let under = self.bracket(&[')']);
            let base = name(text.trim_end_matches('_'), start, end);
            return part(
                Set::Scripts(Box::new(base), Some(Box::new(under)), None),
                start,
                self.at,
            );
        }

        name(&text, start, self.at)
    }

    // The words that stand for a sign without a value
    fn sign_word(&mut self, word: &str, start: usize, end: usize, opens: bool) -> Option<Part> {
        let over = match word {
            "vec" => Some(Over::Arrow),
            "hat" => Some(Over::Hat),
            "dot" => Some(Over::Dot),
            _ => None,
        };
        let before = match word {
            "grad" => "∇",
            "div" => "∇ ⋅ ",
            "curl" => "∇ × ",
            "partial" => "∂",
            "infinity" | "inf" => "∞",
            _ => "",
        };

        if over.is_none() && before.is_empty() {
            return None;
        }

        self.at = end;
        self.signs = true;

        if before == "∞" {
            return Some(part(upright("∞"), start, end));
        }

        if self.char() == Some('^') && !before.is_empty() {
            return Some(self.before(before, start));
        }

        // "vec(u)", "grad(h)": the brackets say what it is of
        let of = if opens {
            self.at += 1;
            self.bracket(&[')'])
        } else {
            self.skip();
            self.depth += 1;
            let of = match over {
                Some(_) if self.starts_value() => self.atom(),
                _ => self.power_or_missing(),
            };
            self.depth -= 1;
            of
        };

        let set = match over {
            Some(over) => Set::Accent(over, Box::new(of)),
            None => {
                let of = match of.set {
                    Set::Row(_) => {
                        let (from, to) = (of.start, of.end);
                        part(Set::Fence('(', Box::new(of)), from, to)
                    }
                    _ => of,
                };
                Set::Row(vec![part(upright(before), start, end), of])
            }
        };

        Some(part(set, start, self.at))
    }

    // A function and its values, from its bracket
    fn call(&mut self, name: &str, start: usize, name_end: usize, open: usize) -> Part {
        let sign = match name {
            "sum" => Some(Large::Sum),
            "product" => Some(Large::Product),
            "int" | "integrate" => Some(Large::Integral),
            "lim" | "limit" => Some(Large::Limit),
            _ => None,
        };

        if matches!(name, "derive" | "integrate" | "int")
            && let Some(found) = self.about(name, start, name_end, open + 1)
        {
            return found;
        }

        if let Some(sign) = sign
            && let Some(found) = self.ranged(sign, start, open + 1)
        {
            return found;
        }

        self.at = open + 1;
        self.signs |= name == "lim";
        let inner = self.bracket(&[')']);
        let named = |name: &str| part(upright(name), start, name_end);
        let set = match name {
            "sqrt" => Set::Root(Box::new(inner)),
            "abs" => Set::Fence('|', Box::new(inner)),
            "exp" => Set::Scripts(Box::new(named("e")), None, Some(Box::new(inner))),
            "pi" => slanted("π"),
            "power" => match power_of(&inner) {
                Some((base, power)) => {
                    return raise(base, power, start, self.at);
                }
                None => Set::Fence('(', Box::new(inner)),
            },
            name => {
                let (from, to) = (inner.start, inner.end);
                let fence = part(Set::Fence('(', Box::new(inner)), from, to);

                if name == "fact" {
                    let sign = part(Set::Sign("!".to_owned(), Does::Holds), start, name_end);
                    Set::Row(vec![fence, sign])
                } else {
                    let name = if name == "int" { "floor" } else { name };
                    Set::Row(vec![named(name), fence])
                }
            }
        };

        part(set, start, self.at)
    }

    // "derive(f; x)" as d/dx (f), "integrate(f; x)" as ∫ f dx; None when more or less than a letter is after it
    fn about(&mut self, name: &str, start: usize, name_end: usize, from: usize) -> Option<Part> {
        let mut depth = 0_usize;
        let mut parted = None;
        let mut end = None;

        for (at, c) in self.chars.iter().enumerate().skip(from) {
            match c {
                '(' | '[' => depth += 1,
                ')' | ']' if depth == 0 => {
                    end = Some(at);
                    break;
                }
                ')' | ']' => depth -= 1,
                ';' | ',' if depth == 0 && parted.is_some() => return None,
                ';' | ',' if depth == 0 => parted = Some(at),
                _ => {}
            }
        }

        let (parted, end) = (parted?, end?);
        let letter: String = self.chars[parted + 1..end].iter().collect();
        let letter = letter.trim();

        if self.depth >= MAX_DEPTH
            || !crate::typed::one_letter(letter)
            || !letter.chars().all(char::is_alphanumeric)
        {
            return None;
        }

        let bars = std::mem::take(&mut self.bars);
        let outer = std::mem::take(&mut self.ranges);
        self.at = from;
        self.depth += 1;
        self.brackets += 1;
        let body = self.row(&[';', ',']);
        self.brackets -= 1;
        self.depth -= 1;
        self.bars = bars;
        self.ranges = outer;
        self.at = end + 1;
        let (begins, ends) = (body.start, body.end);
        let fenced = |body: Part| part(Set::Fence('(', Box::new(body)), begins, ends);
        let step = part(
            Set::Row(vec![
                part(upright("d"), parted, parted),
                self::name(letter, parted + 1, end),
            ]),
            parted,
            end,
        );

        let set = if name == "derive" {
            let over = part(upright("d"), start, name_end);
            let sign = part(
                Set::Fraction(Box::new(over), Box::new(step)),
                start,
                name_end,
            );
            Set::Row(vec![sign, fenced(body)])
        } else {
            let body = match &body.set {
                Set::Row(parts) if parts.iter().any(|one| joins(&one.set)) => fenced(body),
                _ => body,
            };
            let sign = part(Set::Large(Large::Integral, None, None), start, name_end);
            let space = part(upright("\u{2009}"), ends, ends);
            Set::Row(vec![sign, body, space, step])
        };

        Some(part(set, start, self.at))
    }

    // Whether the brackets opened there hold a value, then a range (or, for a limit, anything): looked at
    // first, so that brackets one in another are never read twice
    fn has_range(&self, from: usize, any: bool) -> bool {
        let mut open = 0usize;
        let mut after = false;

        for (at, c) in self.chars.iter().enumerate().skip(from) {
            match c {
                '(' | '[' => open += 1,
                ')' | ']' if open == 0 => return false,
                ')' | ']' => open -= 1,
                ',' | ';' if open == 0 && any => return true,
                ',' | ';' if open == 0 => after = true,
                '.' if open == 0 && after && self.chars.get(at + 1) == Some(&'.') => return true,
                _ => {}
            }
        }

        false
    }

    // "sum(k^2; k = 1..n)", "lim(f; x -> 0)": the large sign with its bounds, then what it is of; None when
    // there is no range
    fn ranged(&mut self, sign: Large, start: usize, from: usize) -> Option<Part> {
        if self.depth >= MAX_DEPTH
            || self.unranged.contains(&from)
            || !self.has_range(from, sign == Large::Limit)
        {
            return None;
        }

        let signs = self.signs;
        let bars = std::mem::take(&mut self.bars);
        let outer = std::mem::take(&mut self.ranges);
        self.at = from;
        self.depth += 1;
        self.brackets += 1;
        let body = self.row(&[';', ',', ')']);
        let mut found = None;

        if matches!(self.char(), Some(';' | ',')) {
            self.at += 1;
            self.ranges = 1;
            let low = self.row(&[';', ',', ')']);
            self.ranges = 0;
            let high = self.through().then(|| {
                self.at += 2;
                self.row(&[';', ',', ')'])
            });

            if matches!(self.char(), Some(')') | None) && (high.is_some() || sign == Large::Limit) {
                found = Some((low, high));
            }
        }

        self.brackets -= 1;
        self.depth -= 1;
        self.bars = bars;
        self.ranges = outer;

        let Some((low, high)) = found else {
            // No relation is counted between brackets
            self.signs = signs;
            self.unranged.push(from);
            return None;
        };

        if self.char() == Some(')') {
            self.at += 1;
        }

        // A sum over a range is calculated; the others are only written
        self.signs |= sign != Large::Sum;
        let (begins, ends) = (body.start, body.end);
        let body = match &body.set {
            Set::Row(parts) if parts.iter().any(|one| joins(&one.set)) => {
                part(Set::Fence('(', Box::new(body)), begins, ends)
            }
            _ => body,
        };
        let large = part(
            Set::Large(sign, Some(Box::new(low)), high.map(Box::new)),
            start,
            from,
        );

        Some(part(Set::Row(vec![large, body]), start, self.at))
    }
}

fn joins(set: &Set) -> bool {
    matches!(set, Set::Sign(_, Does::Joins))
}

// POWER(a; b): its two values, when it has two
fn power_of(inner: &Part) -> Option<(Part, Part)> {
    let Set::Row(parts) = &inner.set else {
        return None;
    };
    let at = parts
        .iter()
        .position(|one| matches!(one.set, Set::Sign(_, Does::Parts)))?;
    let base = one_or_row(parts[..at].to_vec(), inner.start, parts[at].start);
    let power = one_or_row(parts[at + 1..].to_vec(), parts[at].end, inner.end);
    let (start, end) = (base.start, base.end);
    let base = match base.set {
        Set::Row(_) | Set::Fraction(_, _) => part(Set::Fence('(', Box::new(base)), start, end),
        _ => base,
    };

    Some((base, power))
}

// Whether a product needs its sign to be read: before a number, or beside a name of several letters
fn needs_times(left: Option<&Part>, right: &Part) -> bool {
    fn first(part: &Part) -> &Set {
        match &part.set {
            Set::Row(parts) => parts.first().map_or(&part.set, first),
            Set::Scripts(base, _, _) => first(base),
            set => set,
        }
    }

    fn last(part: &Part) -> &Set {
        match &part.set {
            Set::Row(parts) => parts.last().map_or(&part.set, last),
            Set::Scripts(base, _, _) => last(base),
            set => set,
        }
    }

    let before = matches!(first(right), Set::Word(_) | Set::Missing | Set::Sign(_, _))
        || matches!(first(right), Set::Run(text, Face::Upright)
            if text.starts_with(|c: char| c.is_ascii_digit()));

    before
        || left.is_none_or(|left| match last(left) {
            Set::Word(_) | Set::Missing => true,
            // After a unit
            Set::Run(text, Face::Upright) => text.starts_with('\u{2009}') || text.starts_with('°'),
            _ => false,
        })
}

// A part without the brackets around it all, which a fraction's line or a root's says already
fn bare(of: Part) -> Part {
    match of.set {
        Set::Fence('(', inner) => Part {
            set: inner.set,
            start: of.start,
            end: of.end,
        },
        _ => of,
    }
}

fn raise(base: Part, over: Part, start: usize, end: usize) -> Part {
    let over = Some(Box::new(over));

    match base.set {
        Set::Scripts(of, under, None) => part(Set::Scripts(of, under, over), start, end),
        _ => part(Set::Scripts(Box::new(base), None, over), start, end),
    }
}

fn one_or_row(mut parts: Vec<Part>, start: usize, end: usize) -> Part {
    if parts.len() == 1
        && let Some(one) = parts.pop()
    {
        return one;
    }

    part(Set::Row(parts), start, end)
}

// The Greek letter of a name: rho is ρ, and Delta is Δ
fn greek(word: &str) -> Option<char> {
    let lower = word.to_lowercase();
    let at = GREEK.iter().position(|name| *name == lower)? as u32;
    // Rho is followed by the sigma that ends a word
    let at = if at >= 17 { at + 1 } else { at };
    let first = if word.chars().next().is_some_and(char::is_uppercase) {
        0x391
    } else {
        0x3b1
    };

    char::from_u32(first + at)
}

// The letter a word is on paper, when it is one
fn letter(word: &str) -> Option<String> {
    if let Some(letter) = greek(word) {
        return Some(letter.to_string());
    }

    let mut letters = word.chars();
    let first = letters.next().filter(|c| c.is_alphabetic())?;
    letters.next().is_none().then(|| first.to_string())
}

// A name as it is set: a letter slanted, with its index; a longer one upright
fn name(text: &str, start: usize, end: usize) -> Part {
    let (head, under) = match text.split_once('_') {
        Some((head, under)) if !head.is_empty() && !under.is_empty() => (head, Some(under)),
        _ => (text, None),
    };
    let stem = head.trim_end_matches(|c: char| c.is_ascii_digit());
    let mut figures = &head[stem.len()..];

    let base = match letter(stem) {
        Some(one) => slanted(one),
        None => {
            figures = "";
            let mut letters = head.chars();

            match (letters.next(), letters.next(), letters.next()) {
                // ΔP, two letters in one word
                (Some('Δ' | 'δ'), Some(second), None) if second.is_alphabetic() => slanted(head),
                _ => Set::Word(head.to_owned()),
            }
        }
    };

    let index = match (figures, under) {
        ("", None) => return part(base, start, end),
        ("", Some(under)) => under.to_owned(),
        (figures, Some(under)) => format!("{figures},{under}"),
        (figures, None) => figures.to_owned(),
    };
    let index = match letter(&index) {
        Some(one) => slanted(one),
        None => upright(index.replace('_', ",")),
    };

    part(
        Set::Scripts(
            Box::new(part(base, start, end)),
            Some(Box::new(part(index, start, end))),
            None,
        ),
        start,
        end,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    // A short writing of what was read, to compare it
    fn told(part: &Part) -> String {
        let inner = |part: &Part| told(part);
        let some = |part: &Option<Box<Part>>| part.as_ref().map_or(String::new(), |one| told(one));

        match &part.set {
            Set::Run(text, Face::Slanted) => text.clone(),
            Set::Run(text, Face::Upright) => text.replace('\u{2009}', " "),
            Set::Word(text) => format!("'{text}'"),
            Set::Says(text) => format!("\"{text}\""),
            Set::Sign(text, _) => text.clone(),
            Set::Row(parts) => parts.iter().map(inner).collect::<Vec<_>>().join("|"),
            Set::Fraction(over, under) => format!("{{{}/{}}}", told(over), told(under)),
            Set::Scripts(base, under, over) => {
                let mut text = told(base);

                if under.is_some() {
                    text += &format!("_{{{}}}", some(under));
                }

                if over.is_some() {
                    text += &format!("^{{{}}}", some(over));
                }

                text
            }
            Set::Root(of) => format!("√{{{}}}", told(of)),
            Set::Fence(open, of) => {
                format!("{open}{}", told(of) + if *open == '|' { "|" } else { ")" })
            }
            Set::Accent(over, of) => format!("{over:?}{{{}}}", told(of)),
            Set::Large(sign, low, high) => format!("{sign:?}[{};{}]", some(low), some(high)),
            Set::Missing => "□".to_owned(),
        }
    }

    fn paper(text: &str) -> (String, bool) {
        let here = Place {
            page: "Page".to_owned(),
            section: None,
        };
        let paper = read(text, &Names::new(Vec::new()), &here);
        let lines: Vec<String> = paper.lines.iter().map(told).collect();
        (lines.join("\n"), paper.signs)
    }

    #[test]
    fn reads_formulas_as_on_paper() {
        for (text, set) in [
            ("1/n A R_h^(2/3) S^(1/2)", "{1/n}|A|R_{h}^{{2/3}}|S^{{1/2}}"),
            ("12 * 3", "12|×|3"),
            ("V^2/2g", "{V^{2}/2|g}"),
            ("a*b/(c + d)", "{a|b/c|+|d}"),
            ("2pi r", "2|π|r"),
            ("Cables * 3", "'Cables'|×|3"),
            ("sqrt(x^2 + 1)", "√{x^{2}|+|1}"),
            ("|x - 1| + n!", "|x|−|1||+|n|!"),
            ("-x2", "−|x_{2}"),
            ("rho_w * Delta", "ρ_{w}|Δ"),
            ("3 m/s + 5 %", "3| m/s|+|5| %"),
            ("sum(k^2; k = 1..n)", "Sum[k|=|1;n]|k^{2}"),
            ("sum(a; b)", "sum|(a|;|b)"),
            ("SOMME(a; b)", "sum|(a|;|b)"),
            ("max(a, 2)", "max|(a|,|2)"),
            ("1.5e-7", "1.5 × 10^{−7}"),
            ("1 000 * 2", "1 000|×|2"),
            ("a <= b and c != 2", "a|≤|b|\"and\"|c|≠|2"),
            ("2 * -x", "2|×|−|x"),
            ("exp(-t)", "e^{−|t}"),
            // A "'" right after a name is a prime; elsewhere it quotes one
            ("f'(x) + f'(x)", "f|′|(x)|+|f|′|(x)"),
            ("f''(x) f″(x)", "f|′′|(x)|f|′′|(x)"),
            ("f'", "f|′"),
            (
                "f'(2) + 'gap-small' + g'(x)",
                "f|′|(2)|+|'gap-small'|+|g|′|(x)",
            ),
            ("'gap-small' * f'(x)", "'gap-small'|×|f|′|(x)"),
            ("'gap-f'′(2)", "'gap-f'|′|(2)"),
            ("Flow rate''", "'Flow rate'|′′"),
            ("R_h' x'", "R_{h}|′|x|′"),
            ("f'(x)^2/g'(x)", "{f|′|(x)^{2}/g|′|(x)}"),
            ("int(x)", "floor|(x)"),
            // The unit of a list, as a number's
            ("[1; 2] m/s * a", "[1|;|2)| m/s|×|a"),
            ("[1; 2] * a", "[1|;|2)|a"),
        ] {
            assert_eq!(paper(text), (set.to_owned(), false), "{text}");
        }
    }

    #[test]
    fn tells_what_has_no_value() {
        for (text, set) in [
            ("vec(u) = -K grad(h)", "Arrow{u}|=|−|K|∇|h"),
            ("hat x + dot y", "Hat{x}|+|Dot{y}"),
            ("div(u + v)", "∇ ⋅ |(u|+|v)"),
            ("dh/dl", "{dh/dl}"),
            ("d/dx f", "{d/dx}|f"),
            ("partial u / partial t", "{∂|u/∂|t}"),
            ("int(f; x = a..b)", "Integral[x|=|a;b]|f"),
            ("int_a^b f dx", "Integral[a;b]|f|dx"),
            ("lim(1/x; x -> infinity)", "Limit[x|→|∞;]|{1/x}"),
            ("product(k; k = 1..n)", "Product[k|=|1;n]|k"),
            ("a ≈ b +- c", "a|≈|b|±|c"),
            ("a => b", "a|⇒|b"),
            ("x = 2 \"if warm\"", "x|=|2|\"if warm\""),
            ("x_(i + 1)", "x_{i|+|1}"),
        ] {
            assert_eq!(paper(text), (set.to_owned(), true), "{text}");
        }
    }

    #[test]
    fn leaves_a_square_for_what_is_missing() {
        for (text, set) in [
            ("", "□"),
            ("a +", "a|+|□"),
            ("1/", "{1/□}"),
            ("/2", "{□/2}"),
            ("x^", "x^{□}"),
            ("sqrt(", "√{□}"),
            ("(a + ", "(a|+|□)"),
            ("2 *", "2|×|□"),
            ("max(1; ", "max|(1|;|□)"),
            ("a)", "a|)"),
            ("a = b\n= c", "a|=|b\n=|c"),
        ] {
            let (told, _) = paper(text);
            assert_eq!(told, set, "{text}");
        }
    }

    #[test]
    fn reads_whatever_is_typed() {
        for text in [
            "(".repeat(900),
            "^".repeat(900),
            "-".repeat(900),
            "√".repeat(900),
            "|(".repeat(400),
            "sum(".repeat(200),
            "vec ".repeat(200),
            ")}]#@~\\'\"".to_owned(),
            "a..b..".to_owned(),
        ] {
            assert!(!paper(&text).0.is_empty());
        }
    }
}
