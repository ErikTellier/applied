// The units (docs/specs/formulas.md, items 12 to 17): what a unit is made of, how it is read in a unit's
// field ("kN/m") and in a formula ("3 kN per m"), and the one that reads best for a result.
//
// A unit is a factor and the exponents of ten bases: the SI's seven, the pixel, the euro and the dollar,
// which are never converted. The exponents are counted in halves, so that a square root keeps a unit.
// An angle is a plain number: a degree is pi/180.

use std::sync::Arc;

use crate::fault::Fault;

/// How many bases there are: m, kg, s, A, K, mol, cd, px, € and $.
pub const BASES: usize = 10;
/// The exponents of the bases, in halves.
pub type Dims = [i8; BASES];
/// What has no unit.
pub const PLAIN: Dims = [0; BASES];
/// An exponent past this, in halves, is no unit anyone writes.
pub const MAX_HALVES: i32 = 100;

/// A unit known by its symbol.
struct Known {
    symbol: &'static str,
    /// Its exponents, whole.
    dims: Dims,
    factor: f64,
    /// Added after the factor: the degrees Celsius' and Fahrenheit's.
    offset: f64,
    /// The prefixes it takes.
    prefixes: &'static str,
}

const SI: &str = "pnµmkMGT";

const fn known(symbol: &'static str, dims: Dims, factor: f64, prefixes: &'static str) -> Known {
    Known {
        symbol,
        dims,
        factor,
        offset: 0.0,
        prefixes,
    }
}

const KNOWN: &[Known] = &[
    known("m", [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], 1.0, "pnµmcdk"),
    known("g", [0, 1, 0, 0, 0, 0, 0, 0, 0, 0], 1e-3, "nµmk"),
    known("s", [0, 0, 1, 0, 0, 0, 0, 0, 0, 0], 1.0, "pnµm"),
    known("A", [0, 0, 0, 1, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("K", [0, 0, 0, 0, 1, 0, 0, 0, 0, 0], 1.0, "µm"),
    known("mol", [0, 0, 0, 0, 0, 1, 0, 0, 0, 0], 1.0, "nµmk"),
    known("cd", [0, 0, 0, 0, 0, 0, 1, 0, 0, 0], 1.0, "mk"),
    known("px", [0, 0, 0, 0, 0, 0, 0, 1, 0, 0], 1.0, ""),
    known("€", [0, 0, 0, 0, 0, 0, 0, 0, 1, 0], 1.0, ""),
    known("$", [0, 0, 0, 0, 0, 0, 0, 0, 0, 1], 1.0, ""),
    known("N", [1, 1, -2, 0, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("Pa", [-1, 1, -2, 0, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("J", [2, 1, -2, 0, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("W", [2, 1, -3, 0, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("V", [2, 1, -3, -1, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("Ω", [2, 1, -3, -2, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("F", [-2, -1, 4, 2, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("H", [2, 1, -2, -2, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("Hz", [0, 0, -1, 0, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("C", [0, 0, 1, 1, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("T", [0, 1, -2, -1, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("Wb", [2, 1, -2, -1, 0, 0, 0, 0, 0, 0], 1.0, SI),
    known("S", [-2, -1, 3, 2, 0, 0, 0, 0, 0, 0], 1.0, SI),
    // From here on, never chosen for a result by itself
    known("Wh", [2, 1, -2, 0, 0, 0, 0, 0, 0, 0], 3_600.0, "mkMGT"),
    known("bar", [-1, 1, -2, 0, 0, 0, 0, 0, 0, 0], 1e5, "m"),
    known("L", [3, 0, 0, 0, 0, 0, 0, 0, 0, 0], 1e-3, "µmcd"),
    known("t", [0, 1, 0, 0, 0, 0, 0, 0, 0, 0], 1e3, ""),
    known("min", [0, 0, 1, 0, 0, 0, 0, 0, 0, 0], 60.0, ""),
    known("h", [0, 0, 1, 0, 0, 0, 0, 0, 0, 0], 3_600.0, ""),
    known("day", [0, 0, 1, 0, 0, 0, 0, 0, 0, 0], 86_400.0, ""),
    known("inch", [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0.025_4, ""),
    known("foot", [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0.304_8, ""),
    known("°", PLAIN, std::f64::consts::PI / 180.0, ""),
    known("rad", PLAIN, 1.0, "m"),
    known("%", PLAIN, 0.01, ""),
    Known {
        symbol: "°C",
        dims: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
        factor: 1.0,
        offset: 273.15,
        prefixes: "",
    },
    Known {
        symbol: "°F",
        dims: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
        factor: 5.0 / 9.0,
        offset: 459.67 * 5.0 / 9.0,
        prefixes: "",
    },
];

// The first of KNOWN that is never chosen for a result by itself
const CHOSEN: usize = 23;

// Other ways to write some of them
const ALIASES: &[(&str, &str)] = &[
    ("ohm", "Ω"),
    ("Ohm", "Ω"),
    ("l", "L"),
    ("in", "inch"),
    ("ft", "foot"),
    ("EUR", "€"),
    ("USD", "$"),
    ("days", "day"),
];

fn prefix_factor(prefix: char) -> f64 {
    match prefix {
        'p' => 1e-12,
        'n' => 1e-9,
        'µ' => 1e-6,
        'm' => 1e-3,
        'c' => 1e-2,
        'd' => 1e-1,
        'k' => 1e3,
        'M' => 1e6,
        'G' => 1e9,
        'T' => 1e12,
        _ => 1.0,
    }
}

/// Unit
///
/// Usage:  a unit as it is written, "kN/m", and what it is worth in the bases: a value in it times
///         `factor`, plus `offset` (a temperature's alone), is the value calculated with.
#[derive(Debug, Clone, PartialEq)]
pub struct Unit {
    pub dims: Dims,
    pub factor: f64,
    pub offset: f64,
    /// Its symbols as written, each with its exponent in halves.
    parts: Vec<(String, i8)>,
}

/// A unit held by many values at once.
pub type Held = Arc<Unit>;

// A symbol read: which of KNOWN, and its prefix
fn find(word: &str) -> Option<(&'static Known, Option<char>)> {
    // The two signs of the micro, and the two of the ohm, are one
    let word: String = word
        .chars()
        .map(|c| match c {
            '\u{3bc}' => 'µ',
            '\u{2126}' => 'Ω',
            other => other,
        })
        .collect();
    let exact = |symbol: &str| {
        let symbol = ALIASES
            .iter()
            .find(|(alias, _)| *alias == symbol)
            .map_or(symbol, |(_, symbol)| symbol);
        KNOWN.iter().find(|known| known.symbol == symbol)
    };

    if let Some(known) = exact(&word) {
        return Some((known, None));
    }

    let mut rest = word.chars();
    let prefix = match rest.next()? {
        // "uF", as a keyboard without µ writes it
        'u' => 'µ',
        other => other,
    };
    exact(rest.as_str())
        .filter(|known| known.prefixes.contains(prefix))
        .map(|known| (known, Some(prefix)))
}

impl Unit {
    /// The unit of what has none, where the others start from.
    fn one() -> Unit {
        Unit {
            dims: PLAIN,
            factor: 1.0,
            offset: 0.0,
            parts: Vec::new(),
        }
    }

    fn of(known: &Known, prefix: Option<char>) -> Unit {
        let mut symbol = String::new();
        symbol.extend(prefix);
        symbol.push_str(known.symbol);

        Unit {
            dims: known.dims.map(|whole| whole * 2),
            factor: known.factor * prefix.map_or(1.0, prefix_factor),
            offset: known.offset,
            parts: vec![(symbol, 2)],
        }
    }

    // The product by another unit taken to a power in halves (2 for itself, -2 to divide by it);
    // nothing when an exponent is no whole half or is past what is written
    fn times(&self, other: &Unit, halves: i32) -> Option<Unit> {
        let mut unit = self.clone();

        for (own, added) in unit.dims.iter_mut().zip(other.dims) {
            *own = exponent(i32::from(*own) * 2 + i32::from(added) * halves)?;
        }

        for (symbol, power) in &other.parts {
            let added = i32::from(*power) * halves;

            match unit.parts.iter_mut().find(|(own, _)| own == symbol) {
                Some((_, own)) => *own = exponent(i32::from(*own) * 2 + added)?,
                None => unit.parts.push((symbol.clone(), exponent(added)?)),
            }
        }

        unit.parts.retain(|(_, power)| *power != 0);
        unit.factor *= if halves == 2 {
            other.factor
        } else {
            other.factor.powf(f64::from(halves) / 2.0)
        };
        // A degree Celsius in a product is a kelvin
        unit.offset = 0.0;
        Some(unit)
    }

    /// power
    ///
    /// Args:    halves: the power in halves, 4 for the square, 1 for the square root
    /// Returns: the unit to that power, when it is one
    /// Purpose: mm to the fourth stays written in mm⁴
    pub fn power(&self, halves: i32) -> Option<Unit> {
        if halves == 2 {
            return Some(self.clone());
        }

        Unit::one()
            .times(self, halves)
            .filter(|unit| !unit.parts.is_empty())
    }

    /// product
    ///
    /// Args:    other: the unit multiplied, or divided by when `sign` is -1
    /// Returns: the unit of the product when both are written with one same symbol (mm and mm³), the
    ///          one case where what was typed says how the result is best written; else nothing
    pub fn product(&self, other: &Unit, sign: i32) -> Option<Unit> {
        match (self.parts.as_slice(), other.parts.as_slice()) {
            ([(left, _)], [(right, _)]) if left == right => self
                .times(other, 2 * sign)
                .filter(|unit| !unit.parts.is_empty()),
            _ => None,
        }
    }

    /// Whether it is a single symbol with a zero of its own, °C or °F.
    pub fn has_offset(&self) -> bool {
        self.offset != 0.0
    }

    /// text
    ///
    /// Returns: the unit as it is shown: "kN/m", "mm⁴", "/min", "W/(m²·K)"
    pub fn text(&self) -> String {
        let (over, under) = self.halves();
        let mut text = over.join("·");

        match under.as_slice() {
            [] => {}
            [one] => {
                text.push('/');
                text.push_str(one);
            }
            several => {
                text.push_str("/(");
                text.push_str(&several.join("·"));
                text.push(')');
            }
        }

        text
    }

    /// formula_text
    ///
    /// Returns: the unit as a formula writes it after a number: "kN per m", "m per s²", "per min",
    ///          as "/" there is a division of the formula's own
    pub fn formula_text(&self) -> String {
        let (over, under) = self.halves();
        let mut text = over.join("·");

        if !under.is_empty() {
            if !text.is_empty() {
                text.push(' ');
            }

            text.push_str("per ");

            if under.len() == 1 {
                text.push_str(&under[0]);
            } else {
                text.push('(');
                text.push_str(&under.join("·"));
                text.push(')');
            }
        }

        text
    }

    /// Whether it is per cent.
    pub(crate) fn is_percent(&self) -> bool {
        matches!(self.parts.as_slice(), [(symbol, 2)] if symbol == "%")
    }

    /// typed_text
    ///
    /// Returns: the unit as a person types it after a number and typed.rs reads it: "m/s", "/min"; one that
    ///          divides by several as `formula_text`
    pub fn typed_text(&self) -> String {
        let (over, under) = self.halves();

        match under.as_slice() {
            [one] => format!("{}/{one}", over.join("·")),
            _ => self.formula_text(),
        }
    }

    // The symbols with a positive power, then those with a negative one, each with its power
    fn halves(&self) -> (Vec<String>, Vec<String>) {
        let written = |sign: i8| -> Vec<String> {
            self.parts
                .iter()
                .filter(|(_, power)| power.signum() == sign)
                .map(|(symbol, power)| format!("{symbol}{}", power_text(*power * sign)))
                .collect()
        };

        (written(1), written(-1))
    }

    /// read
    ///
    /// Args:    text: what a unit's field holds, "kN/m", "m/s^2", "N·m", "/min"
    /// Returns: the unit; nothing for an empty field
    pub fn read(text: &str) -> Result<Option<Unit>, Fault> {
        let chars: Vec<char> = text.chars().collect();

        match read_at(&chars, 0, true) {
            Ok(Some((unit, end))) if chars[end..].iter().all(|c| c.is_whitespace()) => {
                Ok(Some(unit))
            }
            Ok(None) if text.trim().is_empty() => Ok(None),
            Err(UnitFault::Unknown { word, .. }) => Err(Fault::NotAUnit(word)),
            _ => Err(Fault::NotAUnit(text.trim().to_owned())),
        }
    }

    /// scaled
    ///
    /// Args:    value: a value in the bases
    /// Returns: this unit when the value reads well in it; else, for a single symbol that takes
    ///          prefixes, the prefix that brings the value back between 1 and 1 000
    pub fn scaled(&self, value: f64) -> Unit {
        let shown = (value / self.factor).abs();

        if value == 0.0 || (0.01..10_000.0).contains(&shown) {
            return self.clone();
        }

        match self.parts.as_slice() {
            [(symbol, 2)] => match find(symbol) {
                Some((known, _)) if !known.prefixes.is_empty() => best_prefix(known, value),
                _ => self.clone(),
            },
            _ => self.clone(),
        }
    }
}

// An exponent counted in quarters brought back to halves, when it is a whole number of them
fn exponent(quarters: i32) -> Option<i8> {
    if quarters % 2 != 0 || (quarters / 2).abs() > MAX_HALVES {
        return None;
    }

    i8::try_from(quarters / 2).ok()
}

// "²" for an exponent of 4 halves, nothing for 2, "^1.5" for 3
fn power_text(halves: i8) -> String {
    const RAISED: [char; 10] = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];

    if halves == 2 {
        return String::new();
    }

    if halves % 2 != 0 {
        return format!("^{}", f64::from(halves) / 2.0);
    }

    (halves / 2)
        .to_string()
        .chars()
        .filter_map(|c| c.to_digit(10))
        .map(|digit| RAISED[digit as usize])
        .collect()
}

/// The digit a raised figure stands for: 2 for ².
pub(crate) fn raised_digit(c: char) -> Option<u32> {
    "⁰¹²³⁴⁵⁶⁷⁸⁹"
        .chars()
        .position(|raised| raised == c)
        .and_then(|digit| u32::try_from(digit).ok())
}

// The unit with the largest prefix the value still has a whole one of, or the smallest when it has
// none; the centi and the deci are left to who writes them
fn best_prefix(known: &'static Known, value: f64) -> Unit {
    let size = |unit: &Unit| (value / unit.factor).abs();
    let options: Vec<Unit> = std::iter::once(Unit::of(known, None))
        .chain(
            known
                .prefixes
                .chars()
                .filter(|prefix| !matches!(prefix, 'c' | 'd'))
                .map(|prefix| Unit::of(known, Some(prefix))),
        )
        .collect();
    let largest = options
        .iter()
        .filter(|unit| size(unit) >= 1.0)
        .max_by(|a, b| a.factor.total_cmp(&b.factor));
    let smallest = options.iter().min_by(|a, b| a.factor.total_cmp(&b.factor));

    largest
        .or(smallest)
        .cloned()
        .unwrap_or_else(|| Unit::of(known, None))
}

/// natural
///
/// Args:    dims: a result's exponents; value: the result, in the bases
/// Returns: the unit it reads best in when nothing typed says one: a named one with its prefix
///          (1.592 kHz), else a named one and a base (V/m), else the bases (m/s²)
pub fn natural(dims: &Dims, value: f64) -> Unit {
    let named = |wanted: &Dims| {
        KNOWN[..CHOSEN]
            .iter()
            .find(|known| known.dims.map(|whole| whole * 2) == *wanted)
    };

    if let Some(known) = named(dims) {
        return best_prefix(known, value);
    }

    // The kilogram is the base, not the gram
    let base = |at: usize| Unit::of(&KNOWN[at], (at == 1).then_some('k'));

    if dims.iter().filter(|power| **power != 0).count() > 2 {
        for power in [-2, 2, -4, 4, -6, 6] {
            for (at, own) in dims.iter().enumerate() {
                let mut left = *dims;
                left[at] = own.saturating_sub(power);

                if let Some(unit) = named(&left)
                    .and_then(|known| Unit::of(known, None).times(&base(at), i32::from(power)))
                {
                    return unit;
                }
            }
        }
    }

    dims.iter()
        .enumerate()
        .filter(|(_, power)| **power != 0)
        .fold(Unit::one(), |unit, (at, power)| {
            unit.times(&base(at), i32::from(*power))
                .unwrap_or_else(|| unit.clone())
        })
}

/// Why a unit could not be read.
pub(crate) enum UnitFault {
    /// A word that is no unit, and where it is.
    Unknown {
        word: String,
        start: usize,
        end: usize,
    },
    /// A unit left unfinished, "m per", and where.
    Unfinished { at: usize },
}

// Where the word of a unit that starts at a place ends: letters, or a sign that is a unit by itself
fn word_end(chars: &[char], start: usize, field: bool) -> usize {
    match chars.get(start) {
        Some('€' | '$') => start + 1,
        Some('%') if field => start + 1,
        Some('°') => match chars.get(start + 1) {
            Some('C' | 'F') => start + 2,
            _ => start + 1,
        },
        _ => {
            let mut end = start;

            while chars
                .get(end)
                .is_some_and(|c| c.is_alphabetic() || (end > start && c.is_ascii_digit()))
            {
                end += 1;
            }

            end
        }
    }
}

// The power written after a symbol, "^2", "²", "^-1", in halves, and where it ends
fn power_at(chars: &[char], start: usize) -> Option<(i32, usize)> {
    let mut at = start;
    let mut raised = 0;

    while let Some(digit) = chars.get(at).copied().and_then(raised_digit) {
        raised = (raised * 10 + digit).min(1_000);
        at += 1;
    }

    if at > start {
        return i32::try_from(raised * 2).ok().map(|halves| (halves, at));
    }

    if chars.get(at) != Some(&'^') {
        return None;
    }

    at += 1;
    let from = at;

    if matches!(chars.get(at), Some('-' | '−')) {
        at += 1;
    }

    while chars.get(at).is_some_and(char::is_ascii_digit)
        || (chars.get(at) == Some(&'.') && chars.get(at + 1).is_some_and(char::is_ascii_digit))
    {
        at += 1;
    }

    let written: String = chars[from..at].iter().collect();
    let halves = written.replace('−', "-").parse::<f64>().ok()? * 2.0;

    if halves.fract() != 0.0 || halves.abs() > f64::from(MAX_HALVES) {
        return None;
    }

    Some((halves as i32, at))
}

/// read_at
///
/// Args:    chars, start: a text and a place in it; field: whether it is a unit's field ("kN/m",
///          "N*m", "N m"), else a formula after a number, where only `per` divides and `·` multiplies,
///          as "/" and "*" are the formula's
/// Returns: the unit and where it ends; nothing when no unit starts there
pub(crate) fn read_at(
    chars: &[char],
    start: usize,
    field: bool,
) -> Result<Option<(Unit, usize)>, UnitFault> {
    let skip = |mut at: usize| {
        while chars.get(at).is_some_and(|c| c.is_whitespace()) {
            at += 1;
        }

        at
    };
    let word = |at: usize| -> String {
        chars[at.min(chars.len())..word_end(chars, at, field).max(at).min(chars.len())]
            .iter()
            .collect()
    };
    // Where what follows a divider starts
    let divider = |at: usize| {
        if field && chars.get(at) == Some(&'/') {
            Some(at + 1)
        } else if word(at) == "per" {
            Some(at + 3)
        } else {
            None
        }
    };
    let mut unit = Unit::one();
    let mut at = skip(start);
    let mut end = start;
    let mut first = true;

    // "1/min" in a field
    if field && chars.get(at) == Some(&'1') && chars.get(skip(at + 1)) == Some(&'/') {
        at = skip(at + 1);
    }

    loop {
        let mut sign = 1;
        let mut group = false;

        if let Some(after) = divider(at) {
            sign = -1;
            at = skip(after);

            if chars.get(at) == Some(&'(') {
                group = true;
                at = skip(at + 1);
            }
        } else if !first {
            if matches!(chars.get(at), Some('·' | '⋅')) || (field && chars.get(at) == Some(&'*'))
            {
                let next = skip(at + 1);

                // In a formula, "3 mm · x" multiplies by x
                if !field && find(&word(next)).is_none() {
                    break;
                }

                at = next;
            } else if !field || word(at).is_empty() {
                break;
            }
        }

        // One symbol, or those between the brackets
        loop {
            let name = word(at);

            if name.is_empty() {
                if first && sign == 1 {
                    return Ok(None);
                }

                return Err(UnitFault::Unfinished { at });
            }

            if first && sign == 1 && !field && matches!(name.as_str(), "and" | "or" | "not") {
                return Ok(None);
            }

            let after = word_end(chars, at, field);
            let Some((known, prefix)) = find(&name) else {
                return Err(UnitFault::Unknown {
                    word: name,
                    start: at,
                    end: after,
                });
            };
            let (halves, after) = power_at(chars, after).unwrap_or((2, after));
            let symbol = Unit::of(known, prefix);

            // A temperature alone keeps its zero; in a product it is a difference
            unit = if first && sign == 1 && halves == 2 {
                symbol
            } else {
                unit.times(&symbol, halves * sign)
                    .ok_or(UnitFault::Unfinished { at })?
            };
            first = false;
            end = after;
            at = skip(after);

            if !group {
                break;
            }

            match chars.get(at) {
                Some('·' | '⋅' | '*') => at = skip(at + 1),
                Some(')') => {
                    end = at + 1;
                    at = skip(end);
                    break;
                }
                _ => return Err(UnitFault::Unfinished { at }),
            }
        }
    }

    Ok(Some((unit, end)))
}

/// under_at
///
/// Args:    chars, start: a formula typed and where its number, or its unit, ends; over: the unit read there
/// Returns: the unit divided by the one right after a "/", "/s" in "3 m/s" and "/min" in "180 /min"; that
///          symbol; and where it ends. None when no unit follows the "/" without a space
pub(crate) fn under_at(
    chars: &[char],
    start: usize,
    over: Option<&Unit>,
) -> Option<(Unit, String, usize)> {
    let mut at = start;

    // "180 /min" has a space before it; "3 m /s" divides by a name
    while over.is_none() && chars.get(at).is_some_and(|c| c.is_whitespace()) {
        at += 1;
    }

    if chars.get(at) != Some(&'/') {
        return None;
    }

    let from = at + 1;
    let after = word_end(chars, from, false);
    let name: String = chars.get(from..after)?.iter().collect();
    let (known, prefix) = find(&name)?;
    let (halves, after) = power_at(chars, after).unwrap_or((2, after));

    // "3 m/min(a; b)" calls a function
    if chars.get(after) == Some(&'(') {
        return None;
    }

    let one = Unit::one();
    let unit = over
        .unwrap_or(&one)
        .times(&Unit::of(known, prefix), -halves)?;
    Some((unit, name, after))
}
