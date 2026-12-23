// A formula as a person types it (docs/specs/formulas-for-people.md, items 18 to 25): a comma or a point,
// spaces between the thousands, a product without its sign, capitals, Excel's functions and the French
// ones, |x| and a bracket forgotten at the end. It gives the same tree as the strict reader (parse.rs),
// which alone reads what is stored: so no formula kept ever changes its meaning, and the formula written
// back shows how this one was understood.
//
// What the strict reader takes, this one reads the same. It knows the project's names, for "Cable
// machines" is one name when there is one, and "A R" two letters multiplied when there is none.

use crate::fault::Fault;
use crate::lex::{Token, primes_at, token};
use crate::names::{Names, Place};
use crate::parse::{Formula, Func, Node, Op, Reader, Ref, is_keyword, unreadable};
use crate::unit::{UnitFault, read_at};

/// The names a typed formula may read, and from where.
#[derive(Clone, Copy)]
pub(crate) struct Typing<'a> {
    pub names: &'a Names,
    pub here: &'a Place,
}

/// What a name followed by a bracket stands for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Called {
    Func(Func),
    Sum,
    And,
    Or,
    Not,
    Power,
    Pi,
}

impl Called {
    /// Its name as the formula set writes it.
    fn written(self) -> &'static str {
        match self {
            Called::Func(Func::Fact) => "fact",
            Called::Func(func) => func.name(),
            Called::Sum => "sum",
            Called::And => "and",
            Called::Or => "or",
            Called::Not => "not",
            Called::Power => "power",
            Called::Pi => "pi",
        }
    }
}

// What the formula set reads as the calculation does (paper.rs)
impl<'a> Typing<'a> {
    fn at(self, chars: &'a [char], at: usize, calls: usize) -> Reader<'a> {
        Reader::standing(chars, at, calls, self)
    }

    /// The function called at a place: its name, where the name typed ends, where its bracket opens.
    pub(crate) fn called(self, chars: &[char], at: usize) -> Option<(&'static str, usize, usize)> {
        let (called, end, open) = Typing { ..self }.at(chars, at, 0).called_at(at)?;
        Some((called.written(), end, open))
    }

    /// The name at a place, by its parts, and where it ends.
    pub(crate) fn name(self, chars: &[char], at: usize) -> Option<(Vec<String>, usize)> {
        let mut reader = Typing { ..self }.at(chars, at, 0);
        let parts = reader.typed_name().ok()?;
        Some((parts, reader.at))
    }

    /// number
    ///
    /// Args:    chars: a formula; at: where a number starts; calls: the brackets around
    /// Returns: where its figures end, and where its unit or its percent sign does
    pub(crate) fn number(self, chars: &[char], at: usize, calls: usize) -> (usize, usize) {
        let mut reader = Typing { ..self }.at(chars, at, calls);
        let (next, start, end) = reader.peek();
        let Token::Number { value, .. } = next else {
            return (end.max(at + 1), end.max(at + 1));
        };
        let figures = reader
            .figure(start, end, value)
            .map_or(end, |(_, figures)| figures);

        match reader.one_number() {
            Ok(()) => (figures, reader.at.max(figures)),
            Err(_) => (figures, figures),
        }
    }

    /// list
    ///
    /// Args:    chars: a formula; at: where a list starts, at its bracket; calls: the brackets around
    /// Returns: where the list ends, its unit with it; `at` when it cannot be read
    pub(crate) fn list(self, chars: &[char], at: usize, calls: usize) -> usize {
        let mut reader = Typing { ..self }.at(chars, at, calls);
        reader.one_number().map_or(at, |()| reader.at)
    }
}

// Other names of the functions: Excel's, the French ones and the usual ones, without capitals nor accents
const ALIASES: &[(&str, Called)] = &[
    ("and", Called::And),
    ("arccos", Called::Func(Func::Acos)),
    ("arcsin", Called::Func(Func::Asin)),
    ("arctan", Called::Func(Func::Atan)),
    ("argument", Called::Func(Func::Arg)),
    ("arrondi", Called::Func(Func::Round)),
    ("arrondi.inf", Called::Func(Func::Floor)),
    ("arrondi.sup", Called::Func(Func::Ceil)),
    ("avg", Called::Func(Func::Average)),
    ("barres", Called::Func(Func::Bars)),
    ("camembert", Called::Func(Func::Pie)),
    ("conjugate", Called::Func(Func::Conj)),
    ("conjugue", Called::Func(Func::Conj)),
    ("deriver", Called::Func(Func::Derive)),
    ("derivee", Called::Func(Func::Derive)),
    ("developper", Called::Func(Func::Expand)),
    ("diff", Called::Func(Func::Diff)),
    ("ent", Called::Func(Func::Floor)),
    ("et", Called::And),
    ("factoriser", Called::Func(Func::Factor)),
    ("fact", Called::Func(Func::Fact)),
    ("filtre", Called::Func(Func::Filter)),
    ("filtrer", Called::Func(Func::Filter)),
    ("histogramme", Called::Func(Func::Histogram)),
    ("int", Called::Func(Func::Floor)),
    ("integrale", Called::Func(Func::Integrate)),
    ("integrer", Called::Func(Func::Integrate)),
    ("lim", Called::Func(Func::Limit)),
    ("limite", Called::Func(Func::Limit)),
    ("log10", Called::Func(Func::Log)),
    ("mean", Called::Func(Func::Average)),
    ("mediane", Called::Func(Func::Median)),
    ("module", Called::Func(Func::Abs)),
    ("moyenne", Called::Func(Func::Average)),
    ("nuage", Called::Func(Func::Scatter)),
    ("nb", Called::Func(Func::Count)),
    ("non", Called::Not),
    ("not", Called::Not),
    ("or", Called::Or),
    ("ou", Called::Or),
    ("pi", Called::Pi),
    ("polaire", Called::Func(Func::Polar)),
    ("power", Called::Power),
    ("produit", Called::Func(Func::Product)),
    ("puissance", Called::Power),
    ("racine", Called::Func(Func::Sqrt)),
    ("resoudre", Called::Func(Func::Solve)),
    ("rounddown", Called::Func(Func::Floor)),
    ("roundup", Called::Func(Func::Ceil)),
    ("si", Called::Func(Func::If)),
    ("sierreur", Called::Func(Func::IfError)),
    ("signe", Called::Func(Func::Sign)),
    ("simplifier", Called::Func(Func::Simplify)),
    ("somme", Called::Sum),
    ("stddev", Called::Func(Func::Stdev)),
    ("sum", Called::Sum),
    ("trier", Called::Func(Func::Sort)),
    ("variance", Called::Func(Func::Var)),
    ("wmean", Called::Func(Func::WeightedMean)),
];

// The Greek letters by their names, which are one letter each on paper
pub(crate) const GREEK: &[&str] = &[
    "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa",
    "lambda", "mu", "nu", "xi", "omicron", "pi", "rho", "sigma", "tau", "upsilon", "phi", "chi",
    "psi", "omega",
];

// How many digits make a group of thousands
const GROUP: usize = 3;

// A name without capitals nor the accents of the functions' names
fn plain(name: &str) -> String {
    name.chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'é' | 'è' | 'ê' => 'e',
            _ => c,
        })
        .collect()
}

fn called(name: &str) -> Option<Called> {
    let name = plain(name);

    ALIASES
        .iter()
        .find(|(alias, _)| *alias == name)
        .map(|(_, called)| *called)
        .or_else(|| Func::named(&name).map(Called::Func))
}

/// Whether a word stands for one letter on paper: A, R_h, x2, rho.
pub(crate) fn one_letter(word: &str) -> bool {
    let head = word.split('_').next().unwrap_or(word);
    let letters = head.trim_end_matches(|c: char| c.is_ascii_digit());

    letters.chars().count() == 1 || GREEK.contains(&plain(letters).as_str())
}

/// read
///
/// Args:    text: a formula as typed, maybe after an "="; names, here: the project's, and where it is typed
/// Returns: the formula, its names not yet found
pub(crate) fn read(text: &str, names: &Names, here: &Place) -> Result<Formula, Fault> {
    let typing = Typing { names, here };
    let Some(called) = as_calls(text, &typing) else {
        return Formula::read_with(text, Some(typing));
    };

    // What is wrong is said of the whole formula: its places are those of the calls, not of what was typed
    Formula::read_with(&called, Some(typing)).map_err(|fault| match fault {
        Fault::Unreadable { why, .. } => Fault::Unreadable {
            why,
            start: 0,
            end: text.chars().count(),
        },
        fault => fault,
    })
}

// The signs of calculus as they are written on paper, "d/dx (x^2)", "int_0^1 x^2 dx", "lim_(x -> 0) sin(x)/x",
// "sum_(k = 1)^n k^2", as the functions they stand for (docs/specs/plots-and-algebra.md, item 33); None when there
// is none
fn as_calls(text: &str, typing: &Typing<'_>) -> Option<String> {
    let mut chars: Vec<char> = text.chars().collect();
    let mut found = false;

    // From the last one, so that what is inside another is a function already
    for at in (0..chars.len()).rev() {
        if at > 0 && (chars[at - 1].is_alphanumeric() || chars[at - 1] == '_') && chars[at] != '∫'
        {
            continue;
        }

        if let Some((called, end)) = sign_at(&chars, at, typing) {
            chars.splice(at..end, called.chars());
            found = true;
        }
    }

    found.then(|| chars.into_iter().collect())
}

fn skip(chars: &[char], mut at: usize) -> usize {
    while chars.get(at).is_some_and(|c| c.is_whitespace()) {
        at += 1;
    }

    at
}

// Where the bracket opened there closes, or the end of what it is in when none is opened there
fn closes(chars: &[char], from: usize) -> usize {
    let mut depth = 0_i32;

    for (at, c) in chars.iter().enumerate().skip(from) {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' if depth == 0 => return at,
            ')' | ']' => depth -= 1,
            ';' | ',' if depth == 0 => return at,
            _ => {}
        }
    }

    chars.len()
}

// What is after "_" or "^": a bracket's inside, or a number or a letter with its sign
fn bound(chars: &[char], sign: char, at: usize) -> Option<(String, usize)> {
    let at = skip(chars, at);

    if chars.get(at) != Some(&sign) {
        return None;
    }

    let from = skip(chars, at + 1);

    if chars.get(from) == Some(&'(') {
        let end = closes(chars, from + 1);
        return Some((
            chars[from + 1..end].iter().collect(),
            (end + 1).min(chars.len()),
        ));
    }

    let first = from + usize::from(chars.get(from) == Some(&'-'));
    let mut end = first;

    while chars
        .get(end)
        .is_some_and(|c| c.is_alphanumeric() || matches!(c, '∞' | '.'))
    {
        end += 1;
    }

    (end > first).then(|| (chars[from..end].iter().collect(), end))
}

fn sign_at(chars: &[char], at: usize, typing: &Typing<'_>) -> Option<(String, usize)> {
    let starts = |word: &str| {
        let count = word.chars().count();
        (chars.len() >= at + count && word.chars().eq(chars[at..at + count].iter().copied()))
            .then_some(at + count)
    };
    let free = |name: &str| !typing.names.knows(&[name.to_owned()], typing.here);
    let text = |from: usize, to: usize| chars[from..to].iter().collect::<String>();

    // d/dx (…)
    if let Some(end) = starts("d/d") {
        let letter = *chars.get(end).filter(|c| c.is_alphabetic())?;
        let open = skip(chars, end + 1);

        if chars.get(open) != Some(&'(') || !free("d") {
            return None;
        }

        let close = closes(chars, open + 1);
        return (chars.get(close) == Some(&')')).then(|| {
            (
                format!("derive({}; {letter})", text(open + 1, close)),
                close + 1,
            )
        });
    }

    // ∫ … dx, with its bounds or without
    if let Some(mut end) = starts("∫")
        .or_else(|| starts("int").filter(|end| free("int") && chars.get(*end) != Some(&'(')))
    {
        if chars.get(end).is_some_and(|c| c.is_alphanumeric()) && chars[at] != '∫' {
            return None;
        }

        let low = bound(chars, '_', end);
        end = low.as_ref().map_or(end, |(_, end)| *end);
        let high = bound(chars, '^', end);
        end = high.as_ref().map_or(end, |(_, end)| *end);
        let mut depth = 0_i32;
        let step = (end..chars.len()).take_while(|at| {
            depth += i32::from(matches!(chars[*at], '(' | '['))
                - i32::from(matches!(chars[*at], ')' | ']'));
            depth >= 0
        });
        let step = step.filter(|at| {
            chars[*at] == 'd'
                && *at > end
                && !chars[*at - 1].is_alphabetic()
                && chars.get(at + 1).is_some_and(|c| c.is_alphabetic())
                && !chars
                    .get(at + 2)
                    .is_some_and(|c| c.is_alphanumeric() || *c == '_')
        });
        let step = step.last()?;
        let (body, letter) = (text(end, step), chars[step + 1]);

        if body.trim().is_empty() {
            return None;
        }

        return Some((
            match (low, high) {
                (Some((low, _)), Some((high, _))) => {
                    format!("integrate({body}; {letter} = ({low})..({high}))")
                }
                (None, None) => format!("integrate({body}; {letter})"),
                _ => return None,
            },
            step + 2,
        ));
    }

    // lim_(x -> 0) …, sum_(k = 1)^n …: what follows, to the end of what they are in
    if let Some(end) = starts("lim_").filter(|_| free("lim")) {
        let (to, end) = bound(chars, '_', end - 1)?;
        let close = closes(chars, end);
        let to = to.replace('→', "->");
        return to
            .contains("->")
            .then(|| (format!("limit({}; {to})", text(end, close)), close));
    }

    if let Some(end) = starts("sum_")
        .or_else(|| starts("∑_"))
        .filter(|_| free("sum"))
    {
        let (from, end) = bound(chars, '_', end - 1)?;
        let (to, end) = bound(chars, '^', end)?;
        let close = closes(chars, end);
        return from
            .contains('=')
            .then(|| (format!("sum({}; {from}..({to}))", text(end, close)), close));
    }

    None
}

/// Whether a word is the name of a Greek letter.
pub fn is_greek(word: &str) -> bool {
    GREEK.contains(&word.to_lowercase().as_str())
}

/// is_test
///
/// Args:    text: a formula as typed
/// Returns: whether it ends in true or false; a formula that cannot be read does not
pub fn is_test(text: &str) -> bool {
    let nowhere = Place {
        page: String::new(),
        section: None,
    };

    read(text, &Names::new(Vec::new()), &nowhere).is_ok_and(|formula| formula.is_test())
}

/// surprise
///
/// Args:    formula: one read
/// Returns: what it calculates that a person may not expect, with what to write instead (item 25)
pub fn surprise(formula: &Formula) -> Option<String> {
    surprise_in(&formula.root)
}

fn surprise_in(node: &Node) -> Option<String> {
    let own = match node {
        Node::Call(func @ (Func::Sin | Func::Cos | Func::Tan), args) => match args.as_slice() {
            [
                Node::Number {
                    value,
                    unit: None,
                    percent: false,
                },
            ] if value.abs() > std::f64::consts::TAU && value.fract() == 0.0 => Some(format!(
                "{0} reads radians. For degrees: {0}({value}°)",
                func.name()
            )),
            _ => None,
        },
        Node::Binary(op @ (Op::Add | Op::Sub), _, right) => match right.as_ref() {
            Node::Number {
                value,
                percent: true,
                ..
            } => {
                let (sign, does) = if *op == Op::Add {
                    ('+', "add")
                } else {
                    ('-', "take off")
                };
                Some(format!(
                    "{value} % alone is {}. To {does} {value} %: * (1 {sign} {value} %)",
                    value / 100.0
                ))
            }
            _ => None,
        },
        _ => None,
    };

    own.or_else(|| match node {
        Node::Number { .. } | Node::Ref(_) => None,
        Node::Neg(inner) | Node::Not(inner) | Node::Prime(inner, _) => surprise_in(inner),
        Node::Binary(_, left, right) | Node::Index(left, right) => {
            surprise_in(left).or_else(|| surprise_in(right))
        }
        Node::Call(_, args) | Node::List { items: args, .. } => args.iter().find_map(surprise_in),
        Node::Apply(callee, args) => {
            surprise_in(callee).or_else(|| args.iter().find_map(surprise_in))
        }
        Node::Sum { body, .. } | Node::Build { body, .. } | Node::Lambda { body, .. } => {
            surprise_in(body)
        }
        Node::Span { from, to, step } => surprise_in(from)
            .or_else(|| surprise_in(to))
            .or_else(|| step.as_deref().and_then(surprise_in)),
    })
}

/// A name that may be read where the reader stands: its parts, and where it ends.
struct Run {
    parts: Vec<String>,
    end: usize,
    /// Whether a number or a point comes next, which would be a part of it.
    goes_on: bool,
}

impl Reader<'_> {
    fn knows(&self, parts: &[String]) -> bool {
        matches!(parts, [one] if self.own.contains(one))
            || self
                .typed
                .is_some_and(|typed| typed.names.knows(parts, typed.here))
    }

    /// Whether a name is that of a line whose value is a function, which a bracket right after calls.
    pub(crate) fn is_function(&self, parts: &[String]) -> bool {
        self.typed
            .is_some_and(|typed| typed.names.is_function(parts, typed.here))
    }

    /// Whether the words AND, OR and NOT are the operations: typed in capitals, with no line named so.
    pub(crate) fn loud(&self, word: &str) -> bool {
        self.typed.is_some()
            && matches!(word, "AND" | "OR" | "NOT")
            && !self.knows(&[word.to_owned()])
    }

    fn operation(&self, word: &str) -> bool {
        is_keyword(word) || self.loud(word)
    }

    /// called_at
    ///
    /// Args:    at: where a name may start
    /// Returns: the function called there, where its name ends, and where its bracket opens
    pub(crate) fn called_at(&self, at: usize) -> Option<(Called, usize, usize)> {
        let (Token::Word(first), start, mut end) = token(self.chars, at) else {
            return None;
        };
        let mut name = first;

        // ARRONDI.SUP
        if let (Token::Dot, _, after) = token(self.chars, end)
            && let (Token::Word(second), _, last) = token(self.chars, after)
        {
            name = format!("{name}.{second}");
            end = last;
        }

        // weighted mean(values; weights): the one function of two words
        if plain(&name) == "weighted"
            && let (Token::Word(second), _, last) = token(self.chars, end)
            && plain(&second) == "mean"
        {
            name = "weighted mean".to_owned();
            end = last;
        }

        let (Token::Sign('('), open, _) = token(self.chars, end) else {
            return None;
        };
        let found = called(&name)?;

        // "Count (2 + 3)", on a page that has a line named Count
        if open > end
            && (Func::named(&name).is_none() || found == Called::Func(Func::Diff))
            && self.knows(std::slice::from_ref(&name))
        {
            return None;
        }

        // "R2(1 + a)", on a page that has a resistor named R2; "Re(1 + a)", "module(z + 2)", of a line named so. "diff("
        // right before its bracket was a function already
        let yields = matches!(found, Called::Func(func) if func.gives_way() && func != Func::Diff)
            || matches!(
                plain(&name).as_str(),
                "module" | "argument" | "conjugate" | "conjugue"
            );

        if yields && self.knows(std::slice::from_ref(&name)) {
            return None;
        }

        // "not (a and b)" and "a and (b)" are read as they always were
        (!is_keyword(&name) || start == self.at).then_some((found, end, open))
    }

    /// starts_factor
    ///
    /// Returns: whether what comes next may be multiplied by what was just read, the sign left out; never a
    ///          number: "5 3" is a slip
    pub(crate) fn starts_factor(&self) -> bool {
        self.typed.is_some()
            && match self.peek().0 {
                Token::Word(word) => {
                    word != "per"
                        && !self.is_step(&word)
                        && (!self.operation(&word) || self.called_at(self.at).is_some())
                }
                Token::Sign('[') => !self.follows_closely(),
                Token::Quoted(_)
                | Token::Id(_)
                | Token::Group(_)
                | Token::Root
                | Token::Sign('(') => true,
                Token::Sign('|') => self.bars == 0,
                _ => false,
            }
    }

    /// Whether what comes next follows with no space between.
    pub(crate) fn follows_closely(&self) -> bool {
        self.peek().1 == self.at
    }

    /// figure
    ///
    /// Args:    start: where a number starts; end: where the strict reader ends it; value: what it reads
    /// Returns: the number with its thousands and its comma, and where it ends
    /// Purpose: "1 000", "2,5", "1,200". In the brackets of a function a comma separates: the page has
    ///          written a point there already when the PC writes its decimals with a comma
    pub(crate) fn figure(
        &self,
        start: usize,
        end: usize,
        value: f64,
    ) -> Result<(f64, usize), Fault> {
        let chars = self.chars;
        let digits = |mut at: usize| {
            while chars.get(at).is_some_and(char::is_ascii_digit) {
                at += 1;
            }

            at
        };
        let first = digits(start);
        let group = |at: usize, separates: &dyn Fn(char) -> bool| {
            chars.get(at).is_some_and(|c| separates(*c)) && digits(at + 1) == at + 1 + GROUP
        };
        let space = |c: char| matches!(c, ' ' | '\u{a0}' | '\u{202f}' | '\u{2009}');
        let comma = |c: char| c == ',';
        let mut at = first;
        let mut text: String = chars[start..first].iter().collect();
        let groups = first - start <= GROUP && text != "0" && !text.starts_with('0');

        if groups && group(at, &space) {
            while group(at, &space) {
                text.extend(&chars[at + 1..=at + GROUP]);
                at += 1 + GROUP;
            }
        } else if groups && self.calls == 0 && group(at, &comma) {
            while group(at, &comma) {
                text.extend(&chars[at + 1..=at + GROUP]);
                at += 1 + GROUP;
            }
        }

        let decimal = match chars.get(at) {
            Some('.') => true,
            Some(',') => self.calls == 0 && !(at > first && chars.get(first) == Some(&',')),
            _ => false,
        };

        if decimal && digits(at + 1) > at + 1 {
            let last = digits(at + 1);
            text.push('.');
            text.extend(&chars[at + 1..last]);
            at = last;
        }

        if at <= end && at <= first {
            return Ok((value, end));
        }

        // A power of ten after it
        if matches!(chars.get(at), Some('e' | 'E')) {
            let sign = usize::from(matches!(chars.get(at + 1), Some('+' | '-')));
            let last = digits(at + 1 + sign);

            if last > at + 1 + sign {
                text.extend(&chars[at..last]);
                at = last;
            }
        }

        match text.parse::<f64>() {
            Ok(value) if value.is_finite() => Ok((value, at)),
            _ => Err(unreadable(
                &format!("{text} is too large a number"),
                start,
                at,
            )),
        }
    }

    /// unit_is_letter
    ///
    /// Args:    start: where the number starts; end: where it ends
    /// Returns: whether the word after it is a letter multiplied rather than its unit
    /// Purpose: V^2/2g is over 2 g, gravity, not two grams; and in "2 A R" A is the area, when the page has
    ///          one, as nobody multiplies two amperes by a name without a sign
    pub(crate) fn unit_is_letter(&self, start: usize, end: usize) -> bool {
        let (Token::Word(word), at, after) = token(self.chars, end) else {
            return false;
        };
        let name = [word];

        if !self.knows(&name)
            || !matches!(read_at(self.chars, end, false), Ok(Some((_, unit))) if unit == after)
        {
            return false;
        }

        let before = self.chars[..start]
            .iter()
            .rev()
            .find(|c| !c.is_whitespace());

        if at == end && name[0] == "g" && before == Some(&'/') {
            return true;
        }

        // 2 A'(x): no unit is derived
        if primes_at(self.chars, after).0 > 0 {
            return true;
        }

        let mut next = self.copy();
        next.at = after;
        next.starts_factor()
    }

    /// divides_by_unit
    ///
    /// Args:    end: where a number without a unit ends; name: the unit after the "/" that follows
    /// Returns: whether "180 /min" is meant, 180 every minute, and not a division by what is named so: a
    ///          letter right after the number, as in 1/m, is a name
    pub(crate) fn divides_by_unit(&self, end: usize, name: &str) -> bool {
        !self.knows(&[name.to_owned()])
            && (self.chars.get(end).is_some_and(|c| c.is_whitespace()) || !one_letter(name))
    }

    /// Whether a unit that cannot be read is a name to multiply by: "3 x".
    pub(crate) fn unit_is_name(&self, end: usize, fault: &UnitFault) -> bool {
        let (_, start, _) = token(self.chars, end);
        matches!(fault, UnitFault::Unknown { start: at, .. } if *at == start)
    }

    /// typed_name
    ///
    /// Returns: the name where the reader stands: the longest that is one, "Cable machines" before "Cable";
    ///          with none, one letter alone, the next one being multiplied by it; or else every word, as a
    ///          name nobody has made yet
    pub(crate) fn typed_name(&mut self) -> Result<Vec<String>, Fault> {
        let runs = self.runs();
        let chosen = runs
            .iter()
            .rev()
            .find(|run| !run.goes_on && self.knows(&run.parts))
            .or_else(|| {
                runs.first().filter(|run| {
                    !run.goes_on && run.parts.first().is_some_and(|word| one_letter(word))
                })
            });

        match chosen {
            Some(run) => {
                self.at = run.end;
                Ok(run.parts.clone())
            }
            None => {
                let last = runs.last().map_or(self.at, |run| run.end);
                self.name_until(last)
            }
        }
    }

    // The names that may be read from here, each one word longer than the last
    fn runs(&self) -> Vec<Run> {
        let mut runs: Vec<Run> = Vec::new();
        let mut parts: Vec<String> = Vec::new();
        let mut at = self.at;
        // Whether the next word starts a part, after a point
        let mut opens = true;

        loop {
            let (next, _, end) = token(self.chars, at);

            match next {
                Token::Quoted(name) if opens => {
                    parts.push(name);
                    opens = false;
                }
                Token::Word(word) if !self.operation(&word) && !self.is_step(&word) => {
                    // "x sqrt(4)": the function is not a word of the name
                    if !runs.is_empty() && !opens && self.called_at(at).is_some() {
                        break;
                    }

                    match parts.last_mut() {
                        Some(part) if !opens => {
                            part.push(' ');
                            part.push_str(&word);
                        }
                        _ => parts.push(word),
                    }

                    opens = false;
                }
                Token::Number { whole: true, .. } if !opens => {
                    if let Some(part) = parts.last_mut() {
                        part.push(' ');
                        part.extend(&self.chars[token(self.chars, at).1..end]);
                    }
                }
                Token::Dot if !opens => {
                    if let Some(run) = runs.last_mut() {
                        run.goes_on = true;
                    }

                    opens = true;
                    at = end;
                    continue;
                }
                _ => break,
            }

            at = end;
            runs.push(Run {
                parts: parts.clone(),
                end,
                goes_on: matches!(token(self.chars, end).0, Token::Number { .. }),
            });
        }

        runs
    }

    /// Whether a name right before a bracket may be multiplied by it: one known, or a letter.
    pub(crate) fn may_multiply(&self, parts: &[String]) -> bool {
        self.knows(parts) || matches!(parts, [one] if one_letter(one))
    }

    /// aliased
    ///
    /// Args:    what: the function called; start: where its name starts; args: its values
    /// Returns: what it stands for, for those that are operations here: ET(a; b) is "a and b"
    pub(crate) fn aliased(
        &self,
        what: Called,
        start: usize,
        mut args: Vec<Node>,
    ) -> Result<Node, Fault> {
        let takes = |words: &str| Err(unreadable(words, start, self.at));

        match what {
            Called::And | Called::Or => {
                let op = if what == Called::And { Op::And } else { Op::Or };

                args.into_iter()
                    .reduce(|left, right| Node::Binary(op, Box::new(left), Box::new(right)))
                    .map_or_else(|| takes("It takes 1 value or more"), Ok)
            }
            Called::Not => match (args.pop(), args.is_empty()) {
                (Some(inner), true) => Ok(Node::Not(Box::new(inner))),
                _ => takes("It takes 1 value"),
            },
            Called::Power => match (args.pop(), args.pop(), args.is_empty()) {
                (Some(power), Some(base), true) => {
                    Ok(Node::Binary(Op::Pow, Box::new(base), Box::new(power)))
                }
                _ => takes("It takes 2 values: a number and its power"),
            },
            Called::Pi if args.is_empty() => Ok(Node::Ref(Ref::Name(vec!["pi".to_owned()]))),
            _ => takes("pi takes no value"),
        }
    }
}
