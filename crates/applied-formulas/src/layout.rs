// A formula set as on paper (docs/specs/formulas-for-people.md, items 30 to 37): each letter and each rule
// placed, for a size of 1. This is the only place where a formula is laid out; whoever draws one, the page
// in HTML, its GPU or the thumbnails, draws the letters and the rules given here, in the font whose widths
// font.rs holds.
//
// The places are from the left of the formula and the baseline of its first line, downward positive. What
// they follow is the usual setting of mathematics: a fraction about the axis of the signs, an index and a
// power smaller, brackets and roots as tall as what they hold, taken among the taller ones of the font.

use crate::font::{LETTERS, TALLER};
use crate::names::{Names, Place};
use crate::paper::{self, Does, Face, Large, Over, Part, Set};

/// A letter placed: its code in the font, its pen's place on its baseline, its size.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Letter {
    pub code: char,
    pub x: f64,
    pub y: f64,
    pub size: f64,
}

/// A rule placed: its left, its top, its width and its height.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rule {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// A part of the formula that was typed: its box, and its place in the line typed, in characters.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub start: usize,
    pub end: usize,
}

/// Drawn
///
/// Usage:  a formula set, for a size of 1: how wide it is, how far above and below its first baseline it goes,
///         its letters and its rules, and where each part typed is.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Drawn {
    pub width: f64,
    pub ascent: f64,
    pub descent: f64,
    pub letters: Vec<Letter>,
    pub rules: Vec<Rule>,
    pub spots: Vec<Spot>,
}

/// set
///
/// Args:    text: a formula, as typed or as it is shown, maybe after an "="; names, here: the project's, and
///          where it is; comma: whether its numbers are written with a comma
/// Returns: it set, whatever it holds: what is missing is an empty square
pub fn set(text: &str, names: &Names, here: &Place, comma: bool) -> Drawn {
    let paper = paper::read(text, names, here);
    let setter = Setter { comma };

    setter.lines(&paper.lines)
}

/// has_no_value
///
/// Args:    as for `set`
/// Returns: whether it holds a sign that has no value, or says more than once in a row that a thing is
///          another: it is then only written (items 31 and 33)
pub fn has_no_value(text: &str, names: &Names, here: &Place) -> bool {
    let paper = paper::read(text, names, here);
    paper.signs || paper.relations > 1
}

// The height of the axis the signs are centred on, and how thick a fraction's line is
const AXIS: f64 = 0.258;
const LINE: f64 = 0.055;
// The space between a fraction's line and what is over and under it
const FRACTION_GAP: f64 = 0.15;
// An index's and a power's size, as a share of what they are put on, and the least they get
const SCRIPT: f64 = 0.7;
const LEAST: f64 = 0.5;
// A fraction in a fraction
const INNER: f64 = 0.8;
// The space between two lines of one formula
const LEADING: f64 = 0.4;
const THIN: f64 = 0.16;

// A part laid out, from its own left and baseline
#[derive(Default)]
struct Bit {
    drawn: Drawn,
    /// How far its last letter leans past its width: an index goes back under it.
    leans: f64,
    /// Where its first relation starts and what comes after it, to align lines on.
    anchor: Option<(f64, f64)>,
}

struct Metrics {
    advance: f64,
    left: f64,
    bottom: f64,
    right: f64,
    top: f64,
}

fn metrics(code: char) -> Metrics {
    if let Ok(at) = LETTERS.binary_search_by_key(&code, |(code, _)| *code) {
        let [advance, left, bottom, right, top] = LETTERS[at].1.map(|v| f64::from(v) / 1000.0);
        return Metrics {
            advance,
            left,
            bottom,
            right,
            top,
        };
    }

    // A letter the font has not, drawn in another: about its width
    let advance = if u32::from(code) >= 0x2e80 { 1.0 } else { 0.6 };
    Metrics {
        advance,
        left: 0.0,
        bottom: -0.2,
        right: advance,
        top: 0.8,
    }
}

// A letter and the taller ones of it, from the lowest
fn taller(code: char) -> impl Iterator<Item = char> {
    let found = TALLER
        .iter()
        .find(|(letter, _)| *letter == code)
        .map_or(&[][..], |(_, codes)| codes);

    std::iter::once(code).chain(found.iter().copied())
}

// The code of a slanted letter (scripts/math-font.py); one the font has not slanted stays upright
fn slanted(c: char) -> char {
    let code = match c {
        'a'..='z' | 'A'..='Z' => 0xF200 + u32::from(c),
        'α'..='ω' => 0xF300 + u32::from(c) - 0x380,
        _ => return c,
    };

    char::from_u32(code).unwrap_or(c)
}

impl Bit {
    /// Puts a part in this one, its left and its baseline there.
    fn put(&mut self, other: Bit, x: f64, y: f64) {
        let own = &mut self.drawn;
        own.width = own.width.max(x + other.drawn.width);
        own.ascent = own.ascent.max(other.drawn.ascent - y);
        own.descent = own.descent.max(other.drawn.descent + y);
        own.letters
            .extend(other.drawn.letters.into_iter().map(|one| Letter {
                x: one.x + x,
                y: one.y + y,
                ..one
            }));
        own.rules
            .extend(other.drawn.rules.into_iter().map(|one| Rule {
                x: one.x + x,
                y: one.y + y,
                ..one
            }));
        own.spots
            .extend(other.drawn.spots.into_iter().map(|one| Spot {
                x: one.x + x,
                y: one.y + y,
                ..one
            }));
    }

    fn rule(&mut self, x: f64, y: f64, width: f64, height: f64) {
        let own = &mut self.drawn;
        own.rules.push(Rule {
            x,
            y,
            width,
            height,
        });
        own.width = own.width.max(x + width);
        own.ascent = own.ascent.max(-y);
        own.descent = own.descent.max(y + height);
    }

    /// A place in the line typed, over all this part takes.
    fn spot(mut self, part: &Part) -> Bit {
        let Drawn {
            width,
            ascent,
            descent,
            ..
        } = self.drawn;
        self.drawn.spots.push(Spot {
            x: 0.0,
            y: -ascent,
            width,
            height: ascent + descent,
            start: part.start,
            end: part.end,
        });
        self
    }
}

// Letters one after the other on a baseline
fn letters(text: &str, face: Face, size: f64) -> Bit {
    let mut bit = Bit::default();
    let mut pen = 0.0;

    for (at, c) in text.chars().enumerate() {
        if c.is_whitespace() {
            pen += size * if c == '\u{2009}' { 0.18 } else { 0.25 };
            continue;
        }

        let code = if face == Face::Slanted { slanted(c) } else { c };
        let own = metrics(code);

        if at == 0 {
            pen += (-own.left).max(0.0) * size;
        }

        bit.drawn.letters.push(Letter {
            code,
            x: pen,
            y: 0.0,
            size,
        });
        bit.drawn.ascent = bit.drawn.ascent.max(own.top * size);
        bit.drawn.descent = bit.drawn.descent.max(-own.bottom * size);
        bit.leans = (own.right - own.advance).max(0.0) * size;
        pen += own.advance * size;
    }

    bit.drawn.width = pen + bit.leans;
    bit
}

// One letter, its box's left at the part's
fn glyph(code: char, size: f64) -> Bit {
    let own = metrics(code);
    let mut bit = Bit::default();
    bit.drawn.letters.push(Letter {
        code,
        x: -own.left * size,
        y: 0.0,
        size,
    });
    bit.drawn.width = (own.right - own.left) * size;
    bit.drawn.ascent = own.top * size;
    bit.drawn.descent = -own.bottom * size;
    bit
}

struct Setter {
    comma: bool,
}

impl Setter {
    // The lines of a formula, one under the other, aligned on their first relation
    fn lines(&self, lines: &[Part]) -> Drawn {
        let bits: Vec<Bit> = lines.iter().map(|line| self.part(line, 1.0)).collect();
        let anchor = bits
            .iter()
            .filter_map(|bit| bit.anchor)
            .map(|(at, _)| at)
            .fold(0.0, f64::max);
        let after = bits
            .iter()
            .find_map(|bit| bit.anchor)
            .map_or(0.0, |(at, after)| anchor + after - at);
        let mut all = Bit::default();
        let mut baseline = 0.0;

        for (at, bit) in bits.into_iter().enumerate() {
            let x = match bit.anchor {
                Some((own, _)) => anchor - own,
                None if at == 0 => 0.0,
                None => after,
            };

            if at > 0 {
                baseline = (all.drawn.descent + LEADING + bit.drawn.ascent).max(baseline + 1.35);
            }

            all.put(bit, x, baseline);
        }

        all.drawn
    }

    fn part(&self, part: &Part, size: f64) -> Bit {
        match &part.set {
            Set::Run(text, face) => {
                let number = text.starts_with(|c: char| c.is_ascii_digit() || c == '−');

                if self.comma && number {
                    letters(&text.replace('.', ","), *face, size).spot(part)
                } else {
                    letters(text, *face, size).spot(part)
                }
            }
            Set::Word(text) | Set::Says(text) | Set::Sign(text, _) => {
                letters(text, Face::Upright, size).spot(part)
            }
            Set::Missing => self.missing(size).spot(part),
            Set::Row(parts) => self.row(parts, size),
            Set::Fraction(over, under) => self.fraction(over, under, size),
            Set::Scripts(base, under, over) => {
                self.scripts(base, under.as_deref(), over.as_deref(), size)
            }
            Set::Root(of) => self.root(self.part(of, size), size),
            Set::Fence(open, of) => fenced(*open, self.part(of, size), size),
            Set::Accent(over, of) => self.accent(*over, of, size),
            Set::Large(sign, low, high) => {
                self.large(part, *sign, low.as_deref(), high.as_deref(), size)
            }
        }
    }

    // A small empty square, where something is to be typed
    fn missing(&self, size: f64) -> Bit {
        const SIDE: f64 = 0.5;
        const THICK: f64 = 0.04;
        let (side, thick) = (SIDE * size, THICK * size);
        let left = 0.04 * size;
        let mut bit = Bit::default();
        bit.rule(left, -side, side, thick);
        bit.rule(left, -thick, side, thick);
        bit.rule(left, thick - side, thick, side - 2.0 * thick);
        bit.rule(left + side - thick, thick - side, thick, side - 2.0 * thick);
        bit.drawn.width += left;
        bit
    }

    fn row(&self, parts: &[Part], size: f64) -> Bit {
        let mut row = Bit::default();
        let mut pen = 0.0;
        let mut related = false;

        for (at, part) in parts.iter().enumerate() {
            let bit = self.part(part, size);
            let width = bit.drawn.width;
            row.leans = bit.leans;

            if at > 0 {
                pen += gap(&parts[at - 1].set, &part.set, size) * size;
            }

            if related && let Some((_, after)) = &mut row.anchor {
                *after = pen;
                related = false;
            }

            if matches!(part.set, Set::Sign(_, Does::Relates)) && row.anchor.is_none() {
                row.anchor = Some((pen, pen + width));
                related = true;
            }

            row.put(bit, pen, 0.0);
            pen += width;
        }

        row.drawn.width = row.drawn.width.max(pen);
        row
    }

    fn fraction(&self, over: &Part, under: &Part, size: f64) -> Bit {
        // Small, it is written on one line: R^(2/3)
        if size < 0.95 && !stacked(over) && !stacked(under) {
            let mut bit = Bit::default();
            let mut pen = 0.0;

            for piece in [Some(over), None, Some(under)] {
                let one = match piece {
                    Some(part) => {
                        let one = self.part(part, size);

                        if matches!(part.set, Set::Row(_)) {
                            fenced('(', one, size)
                        } else {
                            one
                        }
                    }
                    None => letters("/", Face::Upright, size),
                };
                let width = one.drawn.width;
                bit.put(one, pen, 0.0);
                pen += width + 0.02 * size;
            }

            return bit;
        }

        let small = (size * INNER).max(LEAST);
        let sized = |part: &Part| {
            if stacked(part) { small } else { size }
        };
        let size = if size < 0.95 { small } else { size };
        let (over, under) = (
            self.part(over, sized(over).min(size)),
            self.part(under, sized(under).min(size)),
        );
        let side = 0.06 * size;
        let width = over.drawn.width.max(under.drawn.width) + 2.0 * side;
        let line = LINE * size;
        let top = -AXIS * size - line / 2.0;
        let gap = FRACTION_GAP * size;
        let mut bit = Bit::default();
        let (over_x, over_y) = (
            side + (width - over.drawn.width) / 2.0,
            top - gap - over.drawn.descent,
        );
        let (under_x, under_y) = (
            side + (width - under.drawn.width) / 2.0,
            top + line + gap + under.drawn.ascent,
        );
        bit.put(over, over_x, over_y);
        bit.put(under, under_x, under_y);
        bit.rule(side, top, width, line);
        bit.drawn.width = width + 2.0 * side;
        bit
    }

    fn scripts(&self, base: &Part, under: Option<&Part>, over: Option<&Part>, size: f64) -> Bit {
        let tall = matches!(
            base.set,
            Set::Fence(_, _) | Set::Fraction(_, _) | Set::Root(_) | Set::Row(_)
        );
        let base = self.part(base, size);
        let small = (size * SCRIPT).max(LEAST.min(size));
        let mut bit = Bit::default();
        let (width, ascent, descent) = (base.drawn.width, base.drawn.ascent, base.drawn.descent);
        // The index goes back under a letter that leans
        let foot = width - base.leans + 0.04 * size;
        bit.put(base, 0.0, 0.0);
        let mut drop = 0.0;

        if let Some(under) = under {
            let under = self.part(under, small);
            drop = (0.2 * size)
                .max(if tall { descent - 0.05 * size } else { 0.0 })
                .max(under.drawn.ascent - 0.38 * size);
            bit.put(under, foot, drop);
        }

        if let Some(over) = over {
            let over = self.part(over, small);
            let rise = (0.4 * size)
                .max(if tall { ascent - 0.35 * size } else { 0.0 })
                .max(over.drawn.descent + 0.28 * size)
                // Never down to the index
                .max(if drop > 0.0 {
                    over.drawn.descent + 0.2 * size
                } else {
                    0.0
                });
            bit.put(over, width + 0.06 * size, -rise);
        }

        bit
    }

    fn root(&self, of: Bit, size: f64) -> Bit {
        let line = 0.06 * size;
        let gap = 0.12 * size;
        let needed = of.drawn.ascent.max(0.5 * size) + of.drawn.descent + gap + line;
        let (code, scale) = tall_enough('√', needed, size);
        let own = metrics(code);
        let top = -(of.drawn.ascent.max(0.5 * size) + gap + line);
        // Its top is the line's; what it has to spare goes down
        let mut sign = Bit::default();
        sign.drawn.letters.push(Letter {
            code,
            x: -own.left * scale,
            y: top + own.top * scale,
            size: scale,
        });
        let end = (own.right - own.left) * scale;
        sign.drawn.width = end;
        sign.drawn.ascent = -top;
        sign.drawn.descent = top + (own.top - own.bottom) * scale;
        let mut bit = sign;
        let inside = of.drawn.width;
        bit.put(of, end + 0.04 * size, 0.0);
        // A hair under the sign, so that no light passes between them
        bit.rule(end - 0.03 * size, top, inside + 0.11 * size, line);
        bit
    }

    fn accent(&self, over: Over, of: &Part, size: f64) -> Bit {
        let leans = matches!(&of.set, Set::Run(_, Face::Slanted));
        let of = self.part(of, size);
        let Drawn { width, ascent, .. } = of.drawn;
        let leaning = of.leans;
        let code = match over {
            Over::Dot => '\u{F1F1}',
            Over::Hat => '\u{F1F0}',
            Over::Arrow => '\u{F1F2}',
        };
        // The widest that is no wider than what it is over
        let code = taller(code)
            .filter(|code| {
                let own = metrics(*code);
                (own.right - own.left) * size <= width
            })
            .last()
            .unwrap_or(code);
        let own = metrics(code);
        let sign = glyph(code, size);
        let middle = width / 2.0 + if leans { 0.05 * size } else { 0.0 };
        let left = (middle - sign.drawn.width / 2.0).max(0.0);
        let rise = ascent + 0.07 * size - own.bottom * size;
        let mut bit = Bit::default();
        bit.put(of, 0.0, 0.0);
        bit.put(sign, left, -rise.max(0.0));
        bit.leans = leaning;
        bit
    }

    fn large(
        &self,
        part: &Part,
        sign: Large,
        low: Option<&Part>,
        high: Option<&Part>,
        size: f64,
    ) -> Bit {
        let small = (size * SCRIPT).max(LEAST.min(size));
        let low = low.map(|low| self.part(low, small));
        let high = high.map(|high| self.part(high, small));
        let mut bit = Bit::default();

        if sign == Large::Limit {
            bit.put(letters("lim", Face::Upright, size), 0.0, 0.0);
        } else {
            let code = match sign {
                Large::Sum => '∑',
                Large::Product => '∏',
                _ => '∫',
            };
            let code = if size >= 0.95 {
                taller(code).last().unwrap_or(code)
            } else {
                code
            };
            let own = metrics(code);
            // Its middle on the axis
            let y = ((own.top + own.bottom) / 2.0 - AXIS) * size;
            bit.put(glyph(code, size), 0.0, y);
        }

        let own = bit.drawn.width;
        let mut bit = bit.spot(part);

        if sign == Large::Integral {
            // Its bounds at its side, the lower one back under its slope
            let (ascent, descent) = (bit.drawn.ascent, bit.drawn.descent);

            if let Some(high) = high {
                let y = -(ascent - high.drawn.ascent * 0.6);
                bit.put(high, own + 0.05 * size, y);
            }

            if let Some(low) = low {
                let y = descent - low.drawn.descent * 0.5;
                bit.put(low, own * 0.62, y);
            }

            return bit;
        }

        let width = [&low, &high]
            .into_iter()
            .flatten()
            .map(|one| one.drawn.width)
            .fold(own, f64::max);
        let mut whole = Bit::default();
        let (ascent, descent) = (bit.drawn.ascent, bit.drawn.descent);
        whole.put(bit, (width - own) / 2.0, 0.0);

        if let Some(high) = high {
            let (x, y) = (
                (width - high.drawn.width) / 2.0,
                -(ascent + 0.14 * size + high.drawn.descent),
            );
            whole.put(high, x, y);
        }

        if let Some(low) = low {
            let (x, y) = (
                (width - low.drawn.width) / 2.0,
                descent + 0.14 * size + low.drawn.ascent,
            );
            whole.put(low, x, y);
        }

        whole
    }
}

// The letter of a sign that is at least that tall, and the size to draw it at: past the tallest, it is drawn
// larger
fn tall_enough(code: char, needed: f64, size: f64) -> (char, f64) {
    let height = |code: char| {
        let own = metrics(code);
        own.top - own.bottom
    };
    let found = taller(code).find(|code| height(*code) * size >= needed);

    match found {
        Some(code) => (code, size),
        None => {
            let last = taller(code).last().unwrap_or(code);
            (last, needed / height(last))
        }
    }
}

// What is in brackets, they as tall as it
fn fenced(open: char, of: Bit, size: f64) -> Bit {
    let axis = AXIS * size;
    let half = (of.drawn.ascent - axis)
        .max(of.drawn.descent + axis)
        .max(0.4 * size);
    let inside = of.drawn.width;
    let mut bit = Bit::default();

    if open == '|' {
        let thick = 0.05 * size;
        let (top, height) = (-axis - half - 0.05 * size, 2.0 * half + 0.1 * size);
        bit.rule(0.08 * size, top, thick, height);
        let left = 0.08 * size + thick + 0.07 * size;
        bit.put(of, left, 0.0);
        bit.rule(left + inside + 0.07 * size, top, thick, height);
        bit.drawn.width += 0.08 * size;
        return bit;
    }

    let close = if open == '[' { ']' } else { ')' };
    let mut pen = 0.0;

    // The tallest letter is let a little past its brackets, as on paper
    for (code, inner) in [(open, Some(of)), (close, None)] {
        let (code, scale) = tall_enough(code, 1.84 * half, size);
        let own = metrics(code);
        let sign = glyph(code, scale);
        let width = sign.drawn.width;
        let y = (own.top + own.bottom) / 2.0 * scale - axis;
        bit.put(sign, pen + 0.04 * size, y);
        pen += width + 0.04 * size;

        if let Some(inner) = inner {
            bit.put(inner, pen + 0.04 * size, 0.0);
            pen += inside + 0.04 * size;
        }
    }

    bit.drawn.width = pen + 0.03 * size;
    bit
}

// Whether a part is taller than a line, so that a fraction of it cannot be written on one
fn stacked(part: &Part) -> bool {
    match &part.set {
        Set::Fraction(_, _) | Set::Large(_, _, _) => true,
        Set::Row(parts) => parts.iter().any(stacked),
        Set::Root(of) | Set::Fence(_, of) | Set::Accent(_, of) => stacked(of),
        Set::Scripts(base, _, _) => stacked(base),
        _ => false,
    }
}

// The space between two parts, as a share of the size
fn gap(left: &Set, right: &Set, size: f64) -> f64 {
    // In an index or a power, signs are close
    let small = size < 0.95;
    let around = |wide: f64| if small { wide / 3.0 } else { wide };

    match (left, right) {
        (Set::Sign(_, Does::Holds), _) => 0.03,
        (Set::Sign(_, Does::Relates), _) | (_, Set::Sign(_, Does::Relates)) => around(0.28),
        (Set::Sign(_, Does::Joins), _) | (_, Set::Sign(_, Does::Joins)) => around(0.22),
        (Set::Says(_), _) | (_, Set::Says(_)) => 0.28,
        (Set::Sign(_, Does::Parts), _) => 0.2,
        (_, Set::Sign(_, Does::Parts)) => 0.02,
        (_, Set::Sign(_, Does::Holds)) => 0.04,
        (Set::Large(_, _, _), _) => 0.14,
        // ∂²u
        (Set::Scripts(base, None, _), _) if matches!(&base.set, Set::Run(text, _) if matches!(text.as_str(), "∂" | "∇")) => {
            0.04
        }
        // 2π, 2(a + b); a function's name and its bracket; ∂f
        (Set::Run(text, Face::Upright), right) => {
            let figure = text.starts_with(|c: char| c.is_ascii_digit());

            match right {
                Set::Fence(_, _) => 0.02,
                Set::Run(_, Face::Upright) if figure => 0.0,
                _ if figure || matches!(text.as_str(), "∂" | "∇" | "∇ ⋅ " | "∇ × ") => {
                    0.06
                }
                _ => THIN,
            }
        }
        (_, Set::Fence(open, _)) if *open != '|' => 0.08,
        _ => THIN,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drawn(text: &str) -> Drawn {
        let here = Place {
            page: "Page".to_owned(),
            section: None,
        };
        set(text, &Names::new(Vec::new()), &here, false)
    }

    // The ink of each letter and each rule: left, top, right, bottom
    fn ink(drawn: &Drawn) -> Vec<[f64; 4]> {
        let letters = drawn.letters.iter().map(|one| {
            let own = metrics(one.code);
            [
                one.x + own.left * one.size,
                one.y - own.top * one.size,
                one.x + own.right * one.size,
                one.y - own.bottom * one.size,
            ]
        });
        let rules = drawn
            .rules
            .iter()
            .map(|one| [one.x, one.y, one.x + one.width, one.y + one.height]);
        letters.chain(rules).collect()
    }

    const TWENTY: [&str; 20] = [
        "Q = 1/n A R_h^(2/3) S^(1/2)",
        "vec(q) = -K grad(h)",
        "P + H + V^2/2g = \"constant\"",
        "E = m c^2",
        "x = (-b + sqrt(b^2 - 4a c))/(2a)",
        "sum(k^2; k = 1..n)",
        "product(k; k = 1..n)",
        "int(exp(-x^2); x = 0..infinity)",
        "lim(sin(x)/x; x -> 0) = 1",
        "d/dx x^n = n x^(n - 1)",
        "partial u/partial t = alpha (partial^2 u)/(partial x^2)",
        "div(vec(E)) = rho/epsilon_0",
        "delta = P L^3/(48 E I)",
        "A = pi/4 * (D^2 - d^2)",
        "sqrt(1 + sqrt(1 + sqrt(x)))",
        "|x - x_0| <= 3 mm",
        "1/(1 + 1/(1 + 1/x))",
        "max(Cables; 2) * 3",
        "hat(x) ≈ dot(y) ± 0.5",
        "((a + b)/(c + d))^2 - n!",
    ];

    #[test]
    fn lays_out_twenty_formulas_without_one_letter_on_another() {
        for text in TWENTY {
            let drawn = drawn(text);
            let ink = ink(&drawn);

            for (at, one) in ink.iter().enumerate() {
                assert!(one[0] > -0.03 && one[2] < drawn.width + 0.03, "{text}");
                assert!(-one[1] < drawn.ascent + 0.01, "{text}");
                assert!(one[3] < drawn.descent + 0.01, "{text}");

                for other in &ink[at + 1..] {
                    let across = one[2].min(other[2]) - one[0].max(other[0]);
                    let down = one[3].min(other[3]) - one[1].max(other[1]);
                    // A root's sign goes around what it is of, an integral leans over its bound,
                    // and letters that lean share a little
                    let root = |a: &[f64; 4], b: &[f64; 4]| a[0] <= b[0] && a[2] + 0.04 >= b[2];
                    assert!(
                        across < 0.14 || down < 0.04 || root(one, other) || root(other, one),
                        "{text}: {one:?} and {other:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn puts_each_part_in_its_place() {
        let one = drawn("a/b");
        assert!(one.letters[0].y < -0.3 && one.letters[1].y > 0.3);
        assert_eq!(one.rules.len(), 1);

        // The power above, smaller; the index below
        let one = drawn("R_h^2");
        assert!(one.letters[1].y > 0.0 && one.letters[1].size < 0.8);
        assert!(one.letters[2].y < -0.3 && one.letters[2].size < 0.8);

        // Brackets as tall as what they hold
        let low = drawn("(a)");
        let high = drawn("(a/b)");
        assert_eq!(low.letters[0].code, '(');
        assert!(high.letters[0].code != '(' && high.ascent > low.ascent);

        // Lines aligned on their "="
        let two = drawn("a = b\n= c");
        assert!((two.letters[1].x - two.letters[3].x).abs() < 1e-9);
        assert!(two.letters[3].y > 1.0);
    }

    #[test]
    fn says_where_each_part_was_typed() {
        let one = drawn("1/n A");
        let places: Vec<(usize, usize)> =
            one.spots.iter().map(|one| (one.start, one.end)).collect();
        assert_eq!(places, [(0, 1), (2, 3), (4, 5)]);
        assert!(
            one.spots
                .iter()
                .all(|one| one.width > 0.1 && one.height > 0.1)
        );
    }

    #[test]
    fn writes_numbers_as_the_pc_does() {
        let here = Place {
            page: String::new(),
            section: None,
        };
        let names = Names::new(Vec::new());
        let written = |comma| {
            set("2.5 x", &names, &here, comma)
                .letters
                .iter()
                .map(|one| one.code)
                .collect::<String>()
        };
        assert!(written(true).starts_with("2,5"));
        assert!(written(false).starts_with("2.5"));
    }

    #[test]
    fn is_quick_whatever_is_typed() {
        for text in [
            "(".repeat(900),
            "1/".repeat(450),
            "a^".repeat(450),
            "√(1+".repeat(200),
            // Neither is a value and its range once read to its end: each level was read twice
            format!("{}1{}", "sum(".repeat(38), "; 1..2; 3)".repeat(38)),
            format!("{}1{}", "lim(".repeat(38), "; 1; 3)".repeat(38)),
            format!("{}1{}", "sum(1; ".repeat(38), "..2; 3)".repeat(38)),
            format!(
                "{}1{}",
                "int(sum(".repeat(19),
                "; 1..2; 3); k = 1..2)".repeat(19)
            ),
        ] {
            let drawn = drawn(&text);
            assert!(drawn.width.is_finite() && drawn.ascent.is_finite());
        }
    }
}
