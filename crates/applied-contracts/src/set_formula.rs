// A formula set as on paper, as a rich text's line holds it (docs/specs/formulas-for-people.md, item 30):
// its letters and its rules, placed for a size of 1 by the formulas' engine alone (applied-formulas,
// layout.rs) and drawn as they are by the page's HTML, its GPU and the thumbnails. It is written in
// characters of Unicode's private use before the formula's own text, about two a letter, so that it goes wherever the
// text goes: the chunks, the changes, a copy, an undo. packages/contracts/src/board.set-formula.ts reads it
// alike; the shared fixtures (fixtures/set-formulas.json) hold both sides to the same places.
//
// A number from 0 to 4 095 is one character. The text starts with the width, the height over the baseline
// and that under it; then each letter is its own character (the font's, whose own codes are past these
// numbers) and the step to the next one; a sign changes the size, moves the pen, or draws a rule at it.

/// A letter: its code in the maths font, its pen's place on its baseline and its size, downward positive.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SetLetter {
    pub code: char,
    pub x: f64,
    pub y: f64,
    pub size: f64,
}

/// A rule: its left, its top, its width and its height.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SetRule {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// SetFormula
///
/// Usage:  a formula set, for a size of 1: its width, how far over and under its first baseline it goes, its
///         letters and its rules.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SetFormula {
    pub width: f64,
    pub ascent: f64,
    pub descent: f64,
    pub letters: Vec<SetLetter>,
    pub rules: Vec<SetRule>,
}

/// The least a formula is drawn at to fit its room, as a share of its size; past that it is cut.
pub const SET_LEAST: f64 = 0.6;

// The first of the characters that stand for a number, and how many there are
const NUMBER: u32 = 0xE100;
const NUMBERS: i64 = 4096;
// The signs: a size, the pen moved, a rule
const SIZE: char = '\u{E020}';
const MOVE: char = '\u{E021}';
const RULE: char = '\u{E022}';
// How fine the places, the sizes and the rules' sides are
const PLACE: f64 = 100.0;
const SIZES: f64 = 1000.0;
const SIDE: f64 = 200.0;
// The room "…" takes at the end of a formula cut
const ELLIPSIS: f64 = 0.95;

fn number(value: i64) -> char {
    char::from_u32(NUMBER + value.clamp(0, NUMBERS - 1) as u32).unwrap_or('\u{E100}')
}

fn number_of(c: char) -> Option<i64> {
    let value = i64::from(u32::from(c)) - i64::from(NUMBER);
    (0..NUMBERS).contains(&value).then_some(value)
}

/// write_set
///
/// Args:    set: a formula set
/// Returns: the characters that hold it, read back by `read_set` to a hundredth of its size
pub fn write_set(set: &SetFormula) -> String {
    let up = |value: f64| (value * PLACE).ceil() as i64;
    let mut out = String::new();
    out.push(number(up(set.width) / NUMBERS));
    out.push(number(up(set.width) % NUMBERS));
    out.push(number(up(set.ascent)));
    out.push(number(up(set.descent)));

    let place = |value: f64| (value * PLACE).round() as i64;
    let (mut x, mut y, mut size) = (0_i64, 0_i64, 1000_i64);
    let go = |out: &mut String, x: &mut i64, y: &mut i64, to: (i64, i64)| {
        while (*x, *y) != to {
            let half = NUMBERS / 2;
            let across = (to.0 - *x).clamp(-half, half - 1);
            let down = (to.1 - *y).clamp(-half, half - 1);
            out.extend([MOVE, number(across + half), number(down + half)]);
            *x += across;
            *y += down;
        }
    };

    for (at, letter) in set.letters.iter().enumerate() {
        let own = (letter.size * SIZES).round() as i64;

        if own != size {
            out.extend([SIZE, number(own)]);
            size = own.clamp(0, NUMBERS - 1);
        }

        go(&mut out, &mut x, &mut y, (place(letter.x), place(letter.y)));
        // A character of these ones, typed by someone, is no letter
        let code = if (0xE000..0xF100).contains(&u32::from(letter.code)) || letter.code == '\n' {
            '□'
        } else {
            letter.code
        };
        let step = set
            .letters
            .get(at + 1)
            .map(|next| place(next.x) - x)
            .filter(|step| (0..NUMBERS).contains(step))
            .unwrap_or(0);
        out.extend([code, number(step)]);
        x += step;
    }

    for rule in &set.rules {
        go(&mut out, &mut x, &mut y, (place(rule.x), place(rule.y)));
        let (mut width, height) = ((rule.width * SIDE).round() as i64, rule.height * SIDE);

        // A rule past 20 times the size is several
        while width > 0 {
            let part = width.min(NUMBERS - NUMBERS % 2 - 2);
            out.extend([RULE, number(part), number(height.round().max(1.0) as i64)]);
            width -= part;

            if width > 0 {
                let to = x + (part as f64 / SIDE * PLACE).round() as i64;
                go(&mut out, &mut x, &mut y, (to, place(rule.y)));
            }
        }
    }

    out
}

/// read_set
///
/// Args:    text: what write_set wrote
/// Returns: the formula set; what cannot be read is left out
pub fn read_set(text: &str) -> SetFormula {
    let mut chars = text.chars();
    let mut next = || chars.next().and_then(number_of).unwrap_or(0);
    let width = next() * NUMBERS + next();
    let mut set = SetFormula {
        width: width as f64 / PLACE,
        ascent: next() as f64 / PLACE,
        descent: next() as f64 / PLACE,
        ..SetFormula::default()
    };
    let (mut x, mut y, mut size) = (0_i64, 0_i64, 1.0);

    while let Some(sign) = chars.next() {
        let mut next = || chars.next().and_then(number_of).unwrap_or(0);
        let (left, top) = (x as f64 / PLACE, y as f64 / PLACE);

        match sign {
            SIZE => size = next() as f64 / SIZES,
            MOVE => {
                x += next() - NUMBERS / 2;
                y += next() - NUMBERS / 2;
            }
            RULE => set.rules.push(SetRule {
                x: left,
                y: top,
                width: next() as f64 / SIDE,
                height: next() as f64 / SIDE,
            }),
            code => {
                set.letters.push(SetLetter {
                    code,
                    x: left,
                    y: top,
                    size,
                });
                x += next();
            }
        }
    }

    set
}

/// fit_set
///
/// Args:    set: a formula set; room: the width there is for it, as a share of its size
/// Returns: the share of its size it is drawn at, SET_LEAST at least, and the formula, cut with "…" when that is
///          not enough (docs/specs/formulas-for-people.md, item 37)
pub fn fit_set(set: SetFormula, room: f64) -> (f64, SetFormula) {
    if set.width <= room + 0.001 {
        return (1.0, set);
    }

    let scale = (room / set.width).max(SET_LEAST);
    let room = room / scale;

    if set.width <= room + 0.001 {
        return (scale, set);
    }

    let end = (room - ELLIPSIS).max(0.0);
    let mut letters: Vec<SetLetter> = set
        .letters
        .into_iter()
        .filter(|one| one.x + 0.6 * one.size <= end)
        .collect();
    letters.push(SetLetter {
        code: '…',
        x: end,
        y: 0.0,
        size: 1.0,
    });
    let rules = set
        .rules
        .into_iter()
        .filter(|one| one.x < end)
        .map(|one| SetRule {
            width: one.width.min(end - one.x),
            ..one
        })
        .collect();

    (
        scale,
        SetFormula {
            width: room.max(ELLIPSIS),
            letters,
            rules,
            ..set
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.0101
    }

    #[test]
    fn writes_what_it_reads() {
        let letter = |code, x, y, size| SetLetter { code, x, y, size };
        let set = SetFormula {
            width: 52.31,
            ascent: 1.5,
            descent: 33.2,
            letters: vec![
                letter('Q', 0.0, 0.0, 1.0),
                letter('1', 1.2, -0.65, 0.7),
                letter('n', 50.0, 31.2, 0.7),
                letter('A', 0.4, 0.0, 2.5),
            ],
            rules: vec![SetRule {
                x: 1.1,
                y: -0.285,
                width: 45.0,
                height: 0.055,
            }],
        };
        let read = read_set(&write_set(&set));
        assert!(near(read.width, 52.31) && near(read.ascent, 1.5) && near(read.descent, 33.2));
        assert_eq!(read.letters.len(), 4);

        for (a, b) in read.letters.iter().zip(&set.letters) {
            assert_eq!(a.code, b.code);
            assert!(
                near(a.x, b.x) && near(a.y, b.y) && near(a.size, b.size),
                "{a:?}"
            );
        }

        let long: f64 = read.rules.iter().map(|one| one.width).sum();
        assert!(near(long, 45.0) && near(read.rules[0].height, 0.055));
    }

    #[test]
    fn reads_anything() {
        assert_eq!(read_set(""), SetFormula::default());
        let _ = read_set("\u{E021}\u{E022}abc\u{E020}");
    }

    #[test]
    fn makes_a_formula_smaller_then_cuts_it() {
        let set = || SetFormula {
            width: 10.0,
            letters: (0..10)
                .map(|at| SetLetter {
                    code: 'x',
                    x: f64::from(at),
                    y: 0.0,
                    size: 1.0,
                })
                .collect(),
            rules: vec![SetRule {
                x: 0.0,
                y: 0.0,
                width: 10.0,
                height: 0.1,
            }],
            ..SetFormula::default()
        };
        assert_eq!(fit_set(set(), 12.0).0, 1.0);
        let (scale, whole) = fit_set(set(), 8.0);
        assert!((scale - 0.8).abs() < 1e-9 && whole.letters.len() == 10);
        let (scale, cut) = fit_set(set(), 3.0);
        assert!((scale - SET_LEAST).abs() < 1e-9 && cut.letters.len() < 6);
        assert_eq!(cut.letters.last().map(|one| one.code), Some('…'));
        assert!(cut.rules[0].width < 5.0);
    }
}
