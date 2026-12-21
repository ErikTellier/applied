// The formulas as the board draws them (docs/specs/formulas-for-people.md, items 30 to 34): laid out by the
// formulas' engine, then written in the text of the block that shows them (applied-contracts,
// set_formula.rs), so that the page, its GPU and the thumbnails draw the same letters. A formula already laid
// out is kept: each write looks at every block, and their formulas seldom change.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

use applied_contracts::set_formula::{SetFormula, SetLetter, SetRule, write_set};
use applied_formulas::layout::{self, Drawn};
use applied_formulas::lex::{is_unseen, piece_at};
use applied_formulas::parse::{Node, Op, Ref};
use applied_formulas::{Names, Place, bind_typed, typed};
use serde_json::{Value, json};

// The most formulas kept laid out: those of a large project, some 10 MB
const KEPT: usize = 20_000;

// The formulas laid out, by what was typed and whether their numbers have a comma
type Kept = HashMap<(String, bool), Arc<str>>;

fn encoded(drawn: &Drawn) -> String {
    write_set(&SetFormula {
        width: drawn.width,
        ascent: drawn.ascent,
        descent: drawn.descent,
        letters: drawn
            .letters
            .iter()
            .map(|one| SetLetter {
                code: one.code,
                x: one.x,
                y: one.y,
                size: one.size,
            })
            .collect(),
        rules: drawn
            .rules
            .iter()
            .map(|one| SetRule {
                x: one.x,
                y: one.y,
                width: one.width,
                height: one.height,
            })
            .collect(),
    })
}

/// set_text
///
/// Args:    text: a formula, what it reads written as pieces; comma: whether its numbers have one
/// Returns: it laid out, as a rich text's line holds it
pub fn set_text(text: &str, comma: bool) -> Arc<str> {
    static SET: Mutex<Option<Kept>> = Mutex::new(None);
    let key = (text.to_owned(), comma);
    let mut held = SET.lock().unwrap_or_else(PoisonError::into_inner);
    let kept = held.get_or_insert_default();

    if let Some(found) = kept.get(&key) {
        return found.clone();
    }

    if kept.len() >= KEPT {
        kept.clear();
    }

    let nowhere = Place {
        page: String::new(),
        section: None,
    };
    let drawn = layout::set(text, &Names::new(Vec::new()), &nowhere, comma);
    let set: Arc<str> = encoded(&drawn).into();
    kept.insert(key, set.clone());
    set
}

/// set_typed
///
/// Args:    input: what is typed in a field, maybe after an "="; names, place: those it reads; comma: whether
///          its numbers have one
/// Returns: `{ set, spots }`: it laid out, and where each part typed is, `[x, y, width, height, start, end]`,
///          the last two in the field's own characters (UTF-16): a press on a part puts the caret there
pub fn set_typed(input: &str, names: &Names, place: &Place, comma: bool) -> Value {
    let chars: Vec<char> = input.chars().collect();
    let mut before = chars.iter().take_while(|c| c.is_whitespace()).count();

    if chars.get(before) == Some(&'=') {
        before += 1;
        before += chars[before..]
            .iter()
            .take_while(|c| c.is_whitespace())
            .count();
    }

    let text: String = chars[before..].iter().collect();
    let drawn = layout::set(&text, names, place, comma);
    // Where each character starts in the field's
    let mut units = Vec::with_capacity(chars.len() + 1);
    let mut unit = 0;

    for c in &chars {
        units.push(unit);
        unit += c.len_utf16();
    }

    units.push(unit);
    let at = |place: usize| units[(before + place).min(chars.len())];
    let round = |value: f64| (value * 100.0).round() / 100.0;
    let spots: Vec<Value> = drawn
        .spots
        .iter()
        .map(|spot| {
            json!([
                round(spot.x),
                round(spot.y),
                round(spot.width),
                round(spot.height),
                at(spot.start),
                at(spot.end)
            ])
        })
        .collect();

    json!({ "set": encoded(&drawn), "spots": spots })
}

/// only_written
///
/// Args:    text: a formula as typed; names, place: those it reads
/// Returns: whether it is one that is only written (item 31): it holds a sign that has no value, or has more
///          than a name on its left with letters nobody has made
pub fn only_written(text: &str, names: &Names, place: &Place) -> bool {
    let read = bind_typed(text, names, place, false);

    // "x -> x^2" is a function (docs/specs/plots-and-algebra.md, item 5): its arrow has a value
    if matches!(&read, Ok(formula) if formula.is_function()) {
        return false;
    }

    // "isprime(n), n = 0..49" is a test over a range, whose letter it says
    if !matches!(&read, Ok(formula) if formula.over.is_some())
        && layout::has_no_value(text, names, place)
    {
        return true;
    }

    let Ok(mut formula) = read else {
        return false;
    };

    if !matches!(
        formula.root,
        Node::Binary(Op::Cmp(applied_formulas::parse::Cmp::Eq), _, _)
    ) {
        return false;
    }

    let mut unknown = false;
    formula.each_ref(&mut |read| unknown |= matches!(read, Ref::Name(_)));
    unknown
}

/// Whether a formula as stored ends in true or false.
pub fn tests(stored: &str) -> bool {
    applied_formulas::Formula::read(stored)
        .map_or_else(|_| typed::is_test(stored), |formula| formula.is_test())
}

/// without_pieces
///
/// Args:    text: a formula typed
/// Returns: it with what each piece shows in its place: one only written reads nothing
pub fn without_pieces(text: &str) -> String {
    if !text.chars().any(is_unseen) {
        return text.to_owned();
    }

    let chars: Vec<char> = text.chars().collect();
    let mut out = String::new();
    let mut at = 0;

    while at < chars.len() {
        match piece_at(&chars, at) {
            Some((_, _, shown, end)) => {
                out.extend(&chars[shown..end - 1]);
                at = end;
            }
            None => {
                if !is_unseen(chars[at]) {
                    out.push(chars[at]);
                }

                at += 1;
            }
        }
    }

    out
}

/// is_symbol
///
/// Args:    title: a box's
/// Returns: whether it is a letter, as Q, R_h or rho: its formula is then written after it, "Q = …", rather
///          than under it
pub fn is_symbol(title: &str) -> bool {
    let stem = title.split('_').next().unwrap_or("");
    let mut chars = stem.chars();
    let letter = matches!((chars.next(), chars.next()), (Some(c), None) if c.is_alphabetic());

    title.chars().count() <= 12
        && !title.contains([' ', '/'])
        && (letter || (!stem.is_empty() && typed::is_greek(stem)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names() -> Names {
        Names::new(Vec::new())
    }

    fn nowhere() -> Place {
        Place {
            page: String::new(),
            section: None,
        }
    }

    #[test]
    fn tells_what_is_only_written() {
        for text in [
            "P + H + V^2/2g = constant",
            "vec(q) = -K grad h",
            "int_0^1 x dx",
            "a = b = c",
        ] {
            assert!(only_written(text, &names(), &nowhere()), "{text}");
        }

        for text in [
            "1/n A R_h^(2/3) S^(1/2)",
            "1 + 2 = 3",
            "a < b",
            "sum(2k; k = 1..4)",
            "isprime(n + a), n = 0..49",
        ] {
            assert!(!only_written(text, &names(), &nowhere()), "{text}");
        }
    }

    #[test]
    fn a_letter_starts_its_formula() {
        for title in ["Q", "R_h", "rho", "ρ", "S_max"] {
            assert!(is_symbol(title), "{title}");
        }

        for title in ["", "Flow", "Circuits in use", "12"] {
            assert!(!is_symbol(title), "{title}");
        }
    }

    #[test]
    fn a_part_is_where_it_was_typed() {
        let set = set_typed(" = 𝑥é + 12", &names(), &nowhere(), false);
        let last = set["spots"]
            .as_array()
            .and_then(|spots| spots.iter().find(|spot| spot[5] == 11).cloned())
            .expect("12 is there");
        assert_eq!(last[4], 9);
    }

    #[test]
    fn a_piece_is_what_it_shows() {
        let piece = applied_formulas::lex::piece(12, "Width");
        assert_eq!(without_pieces(&format!("2 {piece} + 1")), "2 Width + 1");
    }
}
