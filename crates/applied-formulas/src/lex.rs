// The words and signs of a formula, read one at a time where the reader stands (docs/specs/formulas.md,
// items 4, 6, 7 and 11; the brackets of a list and the arrow of a function, plots-and-algebra.md). The reader asks for the next one, and may read a unit itself after a number,
// so the cutting is done on demand rather than all at once.

use crate::parse::Group;
use crate::unit::raised_digit;

/// A piece of a formula typed stands for a line whatever it shows ("12", the title two boxes have): its
/// id in figures no one sees, what is shown, then the same sign that opened it
/// (docs/specs/formulas-for-people.md, items 12 and 13). The four figures are signs without a width.
pub const PIECE: char = '\u{2060}';
/// What opens the piece of a box that is not a line yet, by its brick's id.
pub const BRICK_PIECE: char = '\u{206f}';
const PIECE_FIGURES: [char; 4] = ['\u{2061}', '\u{2062}', '\u{2063}', '\u{2064}'];
/// How many figures an id has in a piece, always the same: a piece changed for another moves nothing.
pub const PIECE_DIGITS: usize = 16;

/// piece
///
/// Args:    id: a line; shown: what it is shown as
/// Returns: the piece that stands for it in a formula typed
pub fn piece(id: i64, shown: &str) -> String {
    let figures: String = (0..PIECE_DIGITS)
        .rev()
        .map(|at| PIECE_FIGURES[((id >> (2 * at)) & 3) as usize])
        .collect();
    format!("{PIECE}{figures}{shown}{PIECE}")
}

/// piece_at
///
/// Args:    chars: a formula typed; start: a place in it
/// Returns: the piece that starts there: whether it names a brick, its id, where what it shows starts,
///          and where the piece ends
pub fn piece_at(chars: &[char], start: usize) -> Option<(bool, i64, usize, usize)> {
    let brick = match *chars.get(start)? {
        PIECE => false,
        BRICK_PIECE => true,
        _ => return None,
    };
    let shown = start + 1 + PIECE_DIGITS;
    let mut id = 0;

    for c in chars.get(start + 1..shown)? {
        let figure = PIECE_FIGURES.iter().position(|figure| figure == c)?;
        id = id * 4 + figure as i64;
    }

    let length = chars[shown..].iter().position(|c| *c == PIECE)?;
    Some((brick, id, shown, shown + length + 1))
}

/// Whether a sign is one of those a piece hides.
pub fn is_unseen(c: char) -> bool {
    c == PIECE || c == BRICK_PIECE || PIECE_FIGURES.contains(&c)
}

/// Whether a sign is a prime, which derives the function right before it: f'(x), f″.
pub(crate) fn is_prime_sign(c: char) -> bool {
    matches!(c, '\'' | '′' | '″')
}

/// primes_at
///
/// Args:    chars: a formula; at: where a name was just read
/// Returns: how many times the primes there derive it, and where they end
/// Purpose: a "'" right after a name is a prime and opens no quoted name, for whoever reads a formula
pub(crate) fn primes_at(chars: &[char], at: usize) -> (u8, usize) {
    let mut primes: u8 = 0;
    let mut end = at;

    while let Some(&c) = chars.get(end).filter(|c| is_prime_sign(**c)) {
        primes = primes.saturating_add(if c == '″' { 2 } else { 1 });
        end += 1;
    }

    (primes, end)
}

/// A comparison.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cmp {
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
    Ne,
}

/// A word or a sign of a formula.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Token {
    /// A number; `whole` when written with digits alone, so that it can end a name ("Cables 2").
    Number {
        value: f64,
        whole: bool,
    },
    Word(String),
    /// A name written between quotes, 'gap-small'.
    Quoted(String),
    /// A line by its id, {12}, as formulas are stored.
    Id(i64),
    /// Every value of a section or of a frame, {s12} or {f12}, as formulas are stored.
    Group(Group),
    /// One of + - * / ^ ( ) [ ] , and ! after a value; ; and | as typed alone (typed.rs)
    Sign(char),
    /// "->", between a function's letters and its formula: x -> x^2.
    Arrow,
    Cmp(Cmp),
    Dot,
    /// "..", between a range's ends.
    Through,
    Percent,
    /// Raised figures, ² or ¹⁰.
    Raised(u32),
    /// √
    Root,
    End,
    /// What cannot be read, and why.
    Bad(String),
}

/// token
///
/// Args:    chars: the formula; start: where the reader stands
/// Returns: the next token, where it starts and where it ends
pub(crate) fn token(chars: &[char], start: usize) -> (Token, usize, usize) {
    let mut at = start;

    while chars.get(at).is_some_and(|c| c.is_whitespace()) {
        at += 1;
    }

    let Some(&c) = chars.get(at) else {
        return (Token::End, at, at);
    };
    let next = chars.get(at + 1).copied();
    let one = |token: Token| (token, at, at + 1);
    let two = |token: Token| (token, at, at + 2);

    match c {
        '0'..='9' => number(chars, at),
        'π' => one(Token::Word("pi".to_owned())),
        _ if c.is_alphabetic() || c == '_' => {
            let mut end = at + 1;

            while chars
                .get(end)
                .is_some_and(|c| c.is_alphabetic() || c.is_ascii_digit() || *c == '_')
            {
                end += 1;
            }

            (Token::Word(chars[at..end].iter().collect()), at, end)
        }
        '\'' => quoted(chars, at),
        PIECE => match piece_at(chars, at) {
            Some((_, id, _, end)) => (Token::Id(id), at, end),
            None => one(Token::Bad("This value is no more".to_owned())),
        },
        '{' => {
            let frame = match chars.get(at + 1) {
                Some('s') => Some(false),
                Some('f') => Some(true),
                _ => None,
            };
            let first = at + 1 + usize::from(frame.is_some());
            let mut end = first;

            while chars.get(end).is_some_and(char::is_ascii_digit) {
                end += 1;
            }

            let digits: String = chars[first..end].iter().collect();

            match (chars.get(end), digits.parse::<i64>()) {
                (Some('}'), Ok(id)) => (
                    match frame {
                        Some(frame) => Token::Group(Group { frame, id }),
                        None => Token::Id(id),
                    },
                    at,
                    end + 1,
                ),
                _ => (
                    Token::Bad("A brace is not a sign of a formula".to_owned()),
                    at,
                    at + 1,
                ),
            }
        }
        '-' if next == Some('>') => two(Token::Arrow),
        '→' | '↦' => one(Token::Arrow),
        '+' | '-' | '*' | '/' | '^' | '(' | ')' | '[' | ']' | ',' | ';' | '|' => {
            one(Token::Sign(c))
        }
        '×' | '·' | '⋅' => one(Token::Sign('*')),
        '÷' => one(Token::Sign('/')),
        '−' | '–' => one(Token::Sign('-')),
        '<' if next == Some('=') => two(Token::Cmp(Cmp::Le)),
        '<' if next == Some('>') => two(Token::Cmp(Cmp::Ne)),
        '>' if next == Some('=') => two(Token::Cmp(Cmp::Ge)),
        '=' if next == Some('=') => two(Token::Cmp(Cmp::Eq)),
        '!' if next == Some('=') => two(Token::Cmp(Cmp::Ne)),
        '!' => one(Token::Sign('!')),
        '<' => one(Token::Cmp(Cmp::Lt)),
        '>' => one(Token::Cmp(Cmp::Gt)),
        '=' => one(Token::Cmp(Cmp::Eq)),
        '≤' => one(Token::Cmp(Cmp::Le)),
        '≥' => one(Token::Cmp(Cmp::Ge)),
        '≠' => one(Token::Cmp(Cmp::Ne)),
        '.' if next == Some('.') => two(Token::Through),
        '.' => one(Token::Dot),
        '%' => one(Token::Percent),
        '√' => one(Token::Root),
        '∞' => one(Token::Word("infinity".to_owned())),
        _ if raised_digit(c).is_some() => {
            let mut end = at;
            let mut power: u32 = 0;

            while let Some(digit) = chars.get(end).copied().and_then(raised_digit) {
                power = power.saturating_mul(10).saturating_add(digit);
                end += 1;
            }

            (Token::Raised(power), at, end)
        }
        _ => one(Token::Bad(format!("{c} cannot be read in a formula"))),
    }
}

// A number: digits, maybe a point and digits, maybe a power of ten ("1.5e-7")
fn number(chars: &[char], start: usize) -> (Token, usize, usize) {
    let digits = |mut at: usize| {
        while chars.get(at).is_some_and(char::is_ascii_digit) {
            at += 1;
        }

        at
    };
    let mut end = digits(start);
    let whole = end;

    if chars.get(end) == Some(&'.') && chars.get(end + 1).is_some_and(char::is_ascii_digit) {
        end = digits(end + 1);
    }

    if matches!(chars.get(end), Some('e' | 'E')) {
        let sign = usize::from(matches!(chars.get(end + 1), Some('+' | '-')));

        if chars.get(end + 1 + sign).is_some_and(char::is_ascii_digit) {
            end = digits(end + 1 + sign);
        }
    }

    let text: String = chars[start..end].iter().collect();
    let whole = end == whole;

    match text.parse::<f64>() {
        Ok(value) if value.is_finite() => (Token::Number { value, whole }, start, end),
        _ => (
            Token::Bad(format!("{text} is too large a number")),
            start,
            end,
        ),
    }
}

// A name between quotes, where '' is a quote
fn quoted(chars: &[char], start: usize) -> (Token, usize, usize) {
    let mut name = String::new();
    let mut at = start + 1;

    loop {
        match chars.get(at) {
            None => {
                return (
                    Token::Bad(crate::fault::QUOTE_OPEN.to_owned()),
                    start,
                    chars.len(),
                );
            }
            Some('\'') if chars.get(at + 1) == Some(&'\'') => {
                name.push('\'');
                at += 2;
            }
            Some('\'') => return (Token::Quoted(name), start, at + 1),
            Some(c) => {
                name.push(*c);
                at += 1;
            }
        }
    }
}
