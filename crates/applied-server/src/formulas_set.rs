// The formulas as the board draws them (docs/specs/formulas-for-people.md, items 30 to 34): laid out by the
// formulas' engine, then written in the text of the block that shows them (applied-contracts,
// set_formula.rs), so that the page, its GPU and the thumbnails draw the same letters. A formula already laid
// out is kept: each write looks at every block, and their formulas seldom change.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

use applied_contracts::plot::{PlotShown, Shape, write_plot};
use applied_contracts::set_formula::{SetFormula, SetLetter, SetRule, write_set};
use applied_contracts::surface::{self, PartShown, SurfaceShown, write_surface};
use applied_formulas::charts::{Kind, Name};
use applied_formulas::layout::{self, Drawn};
use applied_formulas::lex::{is_unseen, piece_at};
use applied_formulas::parse::{Node, Op, Ref, curve_text};
use applied_formulas::plot::Plot;
use applied_formulas::surface::{Form, Part, Surfaces};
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

// An axis's title, "v (m/s)"
fn titled(name: &str, unit: &str) -> String {
    match (name, unit) {
        (name, "") => name.to_owned(),
        ("", unit) => unit.to_owned(),
        (name, unit) => format!("{name} ({unit})"),
    }
}

/// surface_text
///
/// Args:    drawn: a plot3d calculated; line: a line's name by its id
/// Returns: it as a rich text's line holds it, each axis titled by its letter and its unit, and each surface with its
///          name; the upright one has the name of a function drawn alone
pub fn surface_text(drawn: &Surfaces, line: &dyn Fn(i64) -> String) -> String {
    let most = letters_for(drawn.sources.len());
    let names: Vec<String> = drawn
        .sources
        .iter()
        .map(|source| curve_name(source, line, most))
        .collect();
    let up = match names.as_slice() {
        [one]
            if !drawn.equal
                && one
                    .chars()
                    .all(|each| each.is_alphanumeric() || each == ' ') =>
        {
            &cut(one.clone(), NAME_LETTERS)
        }
        _ => &drawn.letters[2],
    };
    let [x, y, z] = &drawn.axes;
    let part = |(nth, (part, name)): (usize, (&Part, &String))| PartShown {
        color: nth as u8,
        form: match part.form {
            Form::Heights => surface::Form::Heights,
            Form::Placed => surface::Form::Placed,
        },
        joined: part.joined,
        side: part.side,
        net: part.net,
        nodes: part
            .nodes
            .iter()
            .map(|node| node.map(|node| (node.spot, node.faces)))
            .collect(),
        cuts: part
            .cuts
            .iter()
            .map(|cut| (cut.edge, cut.at, cut.ends))
            .collect(),
        name: name.clone(),
    };

    write_surface(&SurfaceShown {
        turn: drawn.turn.unwrap_or(surface::TURN),
        ends: [x, y, z].map(|axis| (axis.from, axis.to)),
        equal: drawn.equal,
        titles: [
            titled(&drawn.letters[0], &x.unit),
            titled(&drawn.letters[1], &y.unit),
            titled(up, &z.unit),
        ],
        parts: drawn
            .parts
            .iter()
            .zip(&names)
            .enumerate()
            .map(part)
            .collect(),
    })
}

/// plot_text
///
/// Args:    plot: one calculated; line: a line's name by its id; comma: whether its numbers have one
/// Returns: it as a rich text's line holds it, its axes titled "v (m/s)" and "F (N)" when they have a unit. The
///          name of a function drawn alone is its axis's; any other curve has its own beside it
pub fn plot_text(plot: &Plot, line: &dyn Fn(i64) -> String, comma: bool) -> String {
    let named = plot.pieces.iter().filter(|piece| piece.name.is_some());
    let most = letters_for(plot.sources.len() + named.count());
    let mut names: Vec<String> = plot
        .sources
        .iter()
        .map(|source| curve_name(source, line, most))
        .collect();
    let said = |name: &Name, most: usize| match name {
        Name::Source(node) => curve_name(node, line, most),
        Name::Words(words) if comma => with_commas(words),
        Name::Words(words) => words.clone(),
    };
    let lone = match names.as_mut_slice() {
        [one]
            if one
                .chars()
                .all(|each| each.is_alphanumeric() || each == ' ') =>
        {
            cut(std::mem::take(one), NAME_LETTERS)
        }
        _ => String::new(),
    };
    // "x" alone says nothing that is not known
    let letter = if plot.letter == "x" && plot.x.unit.is_empty() {
        ""
    } else {
        &plot.letter
    };
    let across = plot
        .titles
        .0
        .as_ref()
        .map_or_else(|| letter.to_owned(), |name| said(name, NAME_LETTERS));
    let up = plot
        .titles
        .1
        .as_ref()
        .map_or(lone, |name| said(name, NAME_LETTERS));
    let mut curves = plot.curves.to_vec();
    let mut shapes: Vec<(Shape, u8)> = (0..curves.len())
        .map(|nth| (Shape::Line, nth as u8))
        .collect();

    for piece in plot.pieces.iter() {
        curves.push(piece.stretches.clone());
        names.push(
            piece
                .name
                .as_ref()
                .map(|name| said(name, most))
                .unwrap_or_default(),
        );
        let shape = match piece.kind {
            Kind::Line => Shape::Line,
            Kind::Hatch => Shape::Hatch,
            Kind::Dots => Shape::Dots,
            Kind::Boxes => Shape::Boxes,
            Kind::Slices => Shape::Slices,
        };
        shapes.push((shape, piece.color));
    }

    write_plot(&PlotShown {
        x: (plot.x.from, plot.x.to),
        y: (plot.y.from, plot.y.to),
        x_title: titled(&across, &plot.x.unit),
        y_title: titled(&up, &plot.y.unit),
        curves,
        names,
        shapes,
        focus: plot.focus,
        labels: plot
            .labels
            .iter()
            .map(|(at, name)| {
                (
                    *at,
                    said(name, NAME_LETTERS)
                        .chars()
                        .take(NAME_LETTERS)
                        .collect(),
                )
            })
            .collect(),
        marks: plot
            .marks
            .iter()
            .map(|mark| {
                let exact = mark.exact.clone().map(Option::unwrap_or_default);
                (mark.x, mark.y, mark.curve, exact)
            })
            .collect(),
    })
}

// The points of the numbers in words made commas, "y = 2,1x"
fn with_commas(words: &str) -> String {
    let letters: Vec<char> = words.chars().collect();
    let digit = |at: Option<usize>| {
        at.and_then(|at| letters.get(at))
            .is_some_and(char::is_ascii_digit)
    };
    letters
        .iter()
        .enumerate()
        .map(|(at, letter)| {
            if *letter == '.' && digit(at.checked_sub(1)) && digit(Some(at + 1)) {
                ','
            } else {
                *letter
            }
        })
        .collect()
}

// The most letters of a title and of a place's name, and the least a curve's name may have
const NAME_LETTERS: usize = 28;
// The letters the names of all the curves share, a block's text being counted, and the most one may take of them. The
// page lays a long one on several lines, and cuts it to the room its block has
const SHARED_LETTERS: usize = 240;
const MOST_LETTERS: usize = 120;

// How many letters each of so many names may have
fn letters_for(names: usize) -> usize {
    (SHARED_LETTERS / names.max(1)).clamp(NAME_LETTERS, MOST_LETTERS)
}

// A name of so many letters at most
fn cut(name: String, most: usize) -> String {
    if name.chars().count() <= most {
        return name;
    }

    name.chars().take(most - 1).chain(['…']).collect()
}

// A curve's formula as its name: on one line, its whole powers raised
fn curve_name(source: &Node, line: &dyn Fn(i64) -> String, most: usize) -> String {
    let written = curve_text(source, line)
        .replace(" * ", "·")
        .replace("<=", "≤")
        .replace(">=", "≥");
    let mut name = String::new();
    let mut letters = written.chars().peekable();

    while let Some(letter) = letters.next() {
        if letter == '^' && letters.peek().is_some_and(char::is_ascii_digit) {
            while let Some(digit) = letters.next_if(char::is_ascii_digit) {
                name.push(
                    ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹']
                        [digit as usize - '0' as usize],
                );
            }
        } else if letter == '·'
            && name.ends_with(|before: char| before.is_ascii_digit())
            && letters.peek().is_some_and(|after| after.is_alphabetic())
        {
            // "3x", as it is said
        } else {
            name.push(letter);
        }
    }

    cut(name, most)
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
    // Nor are the signs the algebra calculates: d/dx, ∫, lim (docs/specs/plots-and-algebra.md, item 33)
    // Nor is the arrow of the function filter and map are given: filter(Times, t -> t < 12 s)
    if !matches!(&read, Ok(formula) if formula.over.is_some()
        || formula.holds_algebra()
        || formula.holds_given_function())
        && layout::has_no_value(text, names, place)
    {
        return true;
    }

    let Ok(mut formula) = read else {
        return false;
    };

    if !says_equal(&formula.root) {
        return false;
    }

    let mut unknown = false;
    formula.each_ref(&mut |read| unknown |= matches!(read, Ref::Name(_)));
    unknown
}

// Whether a formula says that a thing is another, alone or among tests joined: "x = 1 or x = 2"
fn says_equal(node: &Node) -> bool {
    match node {
        Node::Binary(Op::Cmp(applied_formulas::parse::Cmp::Eq), _, _) => true,
        Node::Binary(Op::And | Op::Or, left, right) => says_equal(left) || says_equal(right),
        Node::Not(inner) => says_equal(inner),
        _ => false,
    }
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
            "a = b = c",
            "a < b < c",
            "2 < 3 and 3 < 4 < 5",
            "x + 0 = 1 or x + 0 = 2",
            "a = b\n= c",
            // Something that goes somewhere, no function given
            "x -> 0 and 1/x -> infinity",
        ] {
            assert!(only_written(text, &names(), &nowhere()), "{text}");
        }

        for text in [
            "1/n A R_h^(2/3) S^(1/2)",
            "1 + 2 = 3",
            "a < b",
            "2 < 3 and 3 < 4",
            "(2 < 3) and (3 < 4)",
            "2 < 3 AND 3 < 4 or not 4 < 5 and 5 = 5",
            "a < b and b < c",
            "sum(2k; k = 1..4)",
            "isprime(n + a), n = 0..49",
            // Calculated since the algebra
            "int_0^1 x dx",
            "∫ x^2 dx",
            // A function given to another
            "filter([1; 2; 3]; t -> t < 3)",
            "2 * sum(map([1; 2]; x -> x^2))[1]",
            "zip(filter([1; 2; 3] s; t -> t < 3 s); [1; 2])",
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
