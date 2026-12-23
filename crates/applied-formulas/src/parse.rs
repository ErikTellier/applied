// A formula read into a tree and written back (docs/specs/formulas.md, items 4 to 11 and 14; lists, ranges
// and functions, docs/specs/plots-and-algebra.md, items 2 to 4). The same
// reader takes what a person types, with names, and what is stored, with ids ("{12} * 3"); the writer
// gives either, with no more brackets than needed, and what it writes reads back the same.
//
// From the loosest to the tightest: a function's arrow, or, and, not, a comparison, a range, + and -, * and
// /, a minus sign, ^, and a number with its unit, then what follows a value without a space: its index
// [1], the primes of a derivative, the brackets of a call. Two words side by side are one name, as a multiplication is always written.

use std::cell::RefCell;
use std::fmt::Write as _;
use std::sync::Arc;

use crate::charts::Fitted;
use crate::fault::{BAR_OPEN, ENDS_SOON, Fault, MAX_BRACKETS, MAX_CHARS};
pub use crate::lex::Cmp;
use crate::lex::{Token, is_prime_sign, is_unseen, primes_at, token};
use crate::plot::Marked;
use crate::typed::{Called, Typing};
use crate::unit::{Held, Unit, UnitFault, read_at, under_at};

// How deep signs may be put one in another (a minus of a minus…), past the brackets' own limit
const MAX_NESTING: usize = 256;
// The longest list of numbers written, a column pasted from a spreadsheet: twenty characters a value
const MAX_LIST_CHARS: usize = 20 * crate::value::MAX_LIST;

// Whether a formula is a list of numbers alone, "[12.1, 11.8, 12.6] s", kept as typed however long it is
// (docs/specs/plots-and-algebra.md, item 24)
fn numbers_only(chars: &[char]) -> bool {
    let text: String = chars.iter().collect();
    let text = text.trim().trim_start_matches('=').trim_start();
    let Some(inside) = text.strip_prefix('[') else {
        return false;
    };
    let Some((values, unit)) = inside.split_once(']') else {
        return false;
    };

    unit.chars().count() <= 40
        && values.chars().all(|c| {
            c.is_ascii_digit()
                || c.is_whitespace()
                || matches!(c, '.' | ',' | ';' | '-' | '+' | 'e' | 'E')
        })
}
// What a range that cannot be read says
const RANGE: &str = "Write a range as n = 1..N";

/// An operation between two values.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op {
    Add,
    Sub,
    Mul,
    Div,
    Pow,
    And,
    Or,
    Cmp(Cmp),
}

/// A function, by its name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Func {
    Sqrt,
    Abs,
    Min,
    Max,
    Round,
    Floor,
    Ceil,
    Mod,
    If,
    Sin,
    Cos,
    Tan,
    Asin,
    Acos,
    Atan,
    Ln,
    Log,
    Exp,
    IsPrime,
    /// A sum of the values given, sum(a, b): that over a range is Node::Sum.
    Sum,
    Average,
    Median,
    Count,
    Product,
    Sign,
    IfError,
    /// n!
    Fact,
    Mode,
    /// range(list): its largest value less its smallest.
    Spread,
    Var,
    Stdev,
    Pvar,
    Pstdev,
    Quantile,
    Iqr,
    WeightedMean,
    /// The values given, made one list: values(Line A).
    Values,
    /// plot(sin(x), x = 0..6): each curve a function, then the range when there is one, a Node::Span.
    Plot,
    Plot3d,
    Triple,
    /// Drawn of lists (charts.rs), alone or in a plot: points(xs, ys), line(xs, ys).
    /// Two functions of one letter, a path's x and y: written (cos(t), sin(t)).
    Pair,
    Polar,
    Points,
    Joined,
    /// scatter(xs, ys, fit = linear): the fit is a Ref::Local, its word.
    Scatter,
    /// bars(labels, values): the labels written in a list are Ref::Local, their words.
    Bars,
    Histogram,
    Boxplot,
    Pie,
    /// The curves fitted to a cloud, functions: linfit(xs, ys).
    LinFit,
    PolyFit,
    ExpFit,
    LogFit,
    PowerFit,
    /// r2(fit): the share of the spread of y a fit follows.
    R2,
    Corr,
    Cov,
    Spearman,
    /// The laws of chance (laws.rs): normal(0, 1).
    Normal,
    Binomial,
    Poisson,
    Uniform,
    Exponential,
    Student,
    ChiSquared,
    /// pdf(law), a function; pdf(law, x), a number; the same for cdf.
    Pdf,
    Cdf,
    /// inverse(law, 0.975)
    Inverse,
    /// sample(law, 100), its values following from its line, or from a seed: sample(law, 100, 2).
    Sample,
    TTest,
    ZTest,
    Chi2Test,
    PValue,
    Statistic,
    Sort,
    Reverse,
    Unique,
    Filter,
    Map,
    CumSum,
    Diff,
    Zip,
    /// The algebra (algebra.rs): derive(x^2, x). The letter it is about is a Ref::Local, a Lambda for where a limit
    /// goes, x -> 0, or an equation, x = 0..1.
    Simplify,
    Expand,
    Factor,
    Collect,
    Together,
    Apart,
    Numerator,
    Denominator,
    Substitute,
    Derive,
    Integrate,
    Limit,
    Series,
    Solve,
    Nsolve,
    /// The parts of a complex number (complex.rs).
    Arg,
    Conj,
    Re,
    Im,
}

// Each function's name and how many values it takes, at least and at most
const FUNCS: &[(&str, Func, usize, usize)] = &[
    ("sqrt", Func::Sqrt, 1, 1),
    ("abs", Func::Abs, 1, 1),
    ("min", Func::Min, 1, usize::MAX),
    ("max", Func::Max, 1, usize::MAX),
    ("round", Func::Round, 1, 2),
    ("floor", Func::Floor, 1, 2),
    ("ceil", Func::Ceil, 1, 2),
    ("mod", Func::Mod, 2, 2),
    ("if", Func::If, 3, 3),
    ("sin", Func::Sin, 1, 1),
    ("cos", Func::Cos, 1, 1),
    ("tan", Func::Tan, 1, 1),
    ("asin", Func::Asin, 1, 1),
    ("acos", Func::Acos, 1, 1),
    ("atan", Func::Atan, 1, 1),
    ("ln", Func::Ln, 1, 1),
    ("log", Func::Log, 1, 1),
    ("exp", Func::Exp, 1, 1),
    ("isprime", Func::IsPrime, 1, 1),
    ("sum", Func::Sum, 1, usize::MAX),
    ("average", Func::Average, 1, usize::MAX),
    ("median", Func::Median, 1, usize::MAX),
    ("count", Func::Count, 1, usize::MAX),
    ("product", Func::Product, 1, usize::MAX),
    ("sign", Func::Sign, 1, 1),
    ("iferror", Func::IfError, 2, 2),
    ("mode", Func::Mode, 1, usize::MAX),
    ("plot", Func::Plot, 1, usize::MAX),
    ("plot3d", Func::Plot3d, 1, usize::MAX),
    ("range", Func::Spread, 1, usize::MAX),
    ("var", Func::Var, 1, usize::MAX),
    ("stdev", Func::Stdev, 1, usize::MAX),
    ("pvar", Func::Pvar, 1, usize::MAX),
    ("pstdev", Func::Pstdev, 1, usize::MAX),
    ("quantile", Func::Quantile, 2, 2),
    ("iqr", Func::Iqr, 1, usize::MAX),
    ("weighted mean", Func::WeightedMean, 2, 2),
    ("values", Func::Values, 1, usize::MAX),
    ("polar", Func::Polar, 1, 1),
    ("points", Func::Points, 1, 2),
    ("line", Func::Joined, 1, 2),
    ("scatter", Func::Scatter, 2, 3),
    ("bars", Func::Bars, 1, usize::MAX),
    ("histogram", Func::Histogram, 1, 2),
    ("boxplot", Func::Boxplot, 1, usize::MAX),
    ("pie", Func::Pie, 1, usize::MAX),
    ("linfit", Func::LinFit, 2, 2),
    ("polyfit", Func::PolyFit, 3, 3),
    ("expfit", Func::ExpFit, 2, 2),
    ("logfit", Func::LogFit, 2, 2),
    ("powerfit", Func::PowerFit, 2, 2),
    ("r2", Func::R2, 1, 1),
    ("corr", Func::Corr, 2, 2),
    ("cov", Func::Cov, 2, 2),
    ("spearman", Func::Spearman, 2, 2),
    ("normal", Func::Normal, 2, 2),
    ("binomial", Func::Binomial, 2, 2),
    ("poisson", Func::Poisson, 1, 1),
    ("uniform", Func::Uniform, 2, 2),
    ("exponential", Func::Exponential, 1, 1),
    ("student", Func::Student, 1, 1),
    ("chi2", Func::ChiSquared, 1, 1),
    ("pdf", Func::Pdf, 1, 2),
    ("cdf", Func::Cdf, 1, 2),
    ("inverse", Func::Inverse, 2, 2),
    ("sample", Func::Sample, 2, 3),
    ("ttest", Func::TTest, 2, 2),
    ("ztest", Func::ZTest, 3, 3),
    ("chi2test", Func::Chi2Test, 2, 2),
    ("pvalue", Func::PValue, 1, 1),
    ("statistic", Func::Statistic, 1, 1),
    ("sort", Func::Sort, 1, 1),
    ("reverse", Func::Reverse, 1, 1),
    ("unique", Func::Unique, 1, 1),
    ("filter", Func::Filter, 2, 2),
    ("map", Func::Map, 2, 2),
    ("cumsum", Func::CumSum, 1, 1),
    ("diff", Func::Diff, 1, 1),
    ("zip", Func::Zip, 2, 2),
    ("simplify", Func::Simplify, 1, 6),
    ("expand", Func::Expand, 1, 6),
    ("factor", Func::Factor, 1, 6),
    ("collect", Func::Collect, 1, 6),
    ("together", Func::Together, 1, 6),
    ("apart", Func::Apart, 1, 6),
    ("numerator", Func::Numerator, 1, 1),
    ("denominator", Func::Denominator, 1, 1),
    ("substitute", Func::Substitute, 2, 9),
    ("derive", Func::Derive, 1, 6),
    ("integrate", Func::Integrate, 1, 6),
    ("limit", Func::Limit, 2, 6),
    ("series", Func::Series, 1, 6),
    ("solve", Func::Solve, 1, 6),
    ("nsolve", Func::Nsolve, 1, 6),
    ("arg", Func::Arg, 1, 1),
    ("conj", Func::Conj, 1, 1),
    ("re", Func::Re, 1, 1),
    ("im", Func::Im, 1, 1),
];

impl Func {
    /// names
    ///
    /// Args:    none
    /// Returns: the name of every function, as a formula is stored
    /// Purpose: the example project is checked to show each of them (applied-server, tests/gallery.rs)
    pub fn names() -> impl Iterator<Item = &'static str> {
        FUNCS.iter().map(|(name, _, _, _)| *name)
    }

    /// The function of a name, as it is stored; n! is written by its sign.
    pub(crate) fn named(name: &str) -> Option<Func> {
        // The mean of the statistics is the average of the spreadsheets
        if name == "mean" {
            return Some(Func::Average);
        }

        FUNCS
            .iter()
            .find(|(written, _, _, _)| *written == name)
            .map(|(_, func, _, _)| *func)
    }

    /// Whether it draws what is no function of x: lists, as points, bars, a pie…, and a path, polar or by two functions.
    pub fn draws_lists(self) -> bool {
        matches!(
            self,
            Func::Polar
                | Func::Pair
                | Func::Points
                | Func::Joined
                | Func::Scatter
                | Func::Bars
                | Func::Histogram
                | Func::Boxplot
                | Func::Pie
        )
    }

    /// Whether it is one of the algebra's, whose letters stay letters.
    pub fn is_algebra(self) -> bool {
        matches!(
            self,
            Func::Simplify
                | Func::Expand
                | Func::Factor
                | Func::Collect
                | Func::Together
                | Func::Apart
                | Func::Numerator
                | Func::Denominator
                | Func::Substitute
                | Func::Derive
                | Func::Integrate
                | Func::Limit
                | Func::Series
                | Func::Solve
                | Func::Nsolve
        )
    }

    /// Whether it is a part of a complex number, whose name a line may have before it: Re, a Reynolds number.
    pub(crate) fn is_part(self) -> bool {
        matches!(self, Func::Arg | Func::Conj | Func::Re | Func::Im)
    }

    /// Whether it gives a law of chance.
    pub fn is_law(self) -> bool {
        matches!(
            self,
            Func::Normal
                | Func::Binomial
                | Func::Poisson
                | Func::Uniform
                | Func::Exponential
                | Func::Student
                | Func::ChiSquared
        )
    }

    /// Whether it tests a hypothesis: its answer is a sentence, and its p-value where a number is read.
    pub fn is_hypothesis(self) -> bool {
        matches!(self, Func::TTest | Func::ZTest | Func::Chi2Test)
    }

    /// Whether it orders, chooses or changes the values of a list.
    pub fn orders(self) -> bool {
        matches!(
            self,
            Func::Sort
                | Func::Reverse
                | Func::Unique
                | Func::Filter
                | Func::Map
                | Func::CumSum
                | Func::Diff
                | Func::Zip
        )
    }

    /// Whether a line of its name wins over it, "sort(2 + 1)" being that line multiplied: a function that came after
    /// pages were written changes nothing of them.
    pub(crate) fn gives_way(self) -> bool {
        self.is_hypothesis()
            || self.is_part()
            || self.orders()
            || matches!(self, Func::R2 | Func::PValue | Func::Statistic)
    }

    // Whether it is about one letter, that may be left out when there is only one
    fn is_about_a_letter(self) -> bool {
        matches!(
            self,
            Func::Collect
                | Func::Apart
                | Func::Derive
                | Func::Integrate
                | Func::Series
                | Func::Solve
                | Func::Nsolve
        )
    }

    /// Whether it gives a curve fitted to a cloud, a function.
    pub fn fits(self) -> bool {
        matches!(
            self,
            Func::LinFit | Func::PolyFit | Func::ExpFit | Func::LogFit | Func::PowerFit
        )
    }

    /// Its name, as it is written.
    pub fn name(self) -> &'static str {
        FUNCS
            .iter()
            .find(|(_, func, _, _)| *func == self)
            .map_or("", |(name, _, _, _)| name)
    }
}

/// A constant.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Const {
    Pi,
    E,
    G,
    /// ∞, a range's end or where a limit goes.
    Infinity,
    /// The square root of -1, where no line nor letter is named i.
    I,
}

impl Const {
    /// The constant a name is, when it is one.
    pub fn named(name: &str) -> Option<Const> {
        match name {
            "pi" => Some(Const::Pi),
            "e" => Some(Const::E),
            "g" => Some(Const::G),
            "infinity" | "∞" => Some(Const::Infinity),
            "i" => Some(Const::I),
            _ => None,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Const::Pi => "pi",
            Const::E => "e",
            Const::G => "g",
            Const::Infinity => "infinity",
            Const::I => "i",
        }
    }
}

/// Group
///
/// Usage:  every value that a section of a page or a frame of a whiteboard holds, "sum(Costs)": one added
///         there later counts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Group {
    pub frame: bool,
    pub id: i64,
}

impl Group {
    /// As a formula is stored.
    pub fn stored(self) -> String {
        format!("{{{}{}}}", if self.frame { 'f' } else { 's' }, self.id)
    }
}

/// What a name in a formula stands for.
#[derive(Debug, Clone, PartialEq)]
pub enum Ref {
    /// As typed, by its parts: `Arm.L` is ["Arm", "L"].
    Name(Vec<String>),
    /// A line, as stored.
    Id(i64),
    /// The values of a section or of a frame.
    Group(Group),
    /// The letter of a range around it.
    Local(String),
    Const(Const),
}

/// A part of a formula.
#[derive(Debug, Clone, PartialEq)]
pub enum Node {
    /// A number as written, with its unit or its percent sign.
    Number {
        value: f64,
        unit: Option<Held>,
        percent: bool,
    },
    Ref(Ref),
    Neg(Box<Node>),
    Not(Box<Node>),
    Binary(Op, Box<Node>, Box<Node>),
    Call(Func, Vec<Node>),
    /// sum(body, k = from..to)
    Sum {
        body: Box<Node>,
        range: Box<Range>,
    },
    /// A list written, [a, b, c], and the unit of its numbers after it: [12.1, 11.8] s.
    List {
        items: Vec<Node>,
        unit: Option<Held>,
    },
    /// A list made by a formula over a letter: [k^2, k = 1..10].
    Build {
        body: Box<Node>,
        name: String,
        over: Box<Node>,
    },
    /// The values from one to another, 1..10, or by a step, 0..1 step 0.1.
    Span {
        from: Box<Node>,
        to: Box<Node>,
        step: Option<Box<Node>>,
    },
    /// A value of a list, or several, counted from 1: Times[1], Times[-1], Times[2..4].
    Index(Box<Node>, Box<Node>),
    /// A function: its letters, its own, and its formula: x -> x^2.
    Lambda {
        letters: Vec<String>,
        body: Box<Node>,
    },
    /// A function called: f(2), f(Times).
    Apply(Box<Node>, Vec<Node>),
    /// A function derived, f' once and f'' twice.
    Prime(Box<Node>, u8),
}

/// A range: its letter and its two ends, both counted.
#[derive(Debug, Clone, PartialEq)]
pub struct Range {
    pub name: String,
    pub from: Node,
    pub to: Node,
}

/// Formula
///
/// Usage:  a formula read; `over` when it is a test over a range, "isprime(n), n = 0..N".
#[derive(Debug, Clone, PartialEq)]
pub struct Formula {
    pub root: Node,
    pub over: Option<Box<Range>>,
    /// Where a person went to a new line (docs/specs/formulas-for-people.md, item 37): the number of its
    /// values and names before each.
    pub breaks: Vec<usize>,
}

impl From<Node> for Formula {
    fn from(root: Node) -> Formula {
        Formula {
            root,
            over: None,
            breaks: Vec::new(),
        }
    }
}

impl Formula {
    /// read
    ///
    /// Args:    text: a formula as typed or as stored, maybe after an "="
    /// Returns: the formula, its names not yet found: those of its ranges' letters are told apart
    pub fn read(text: &str) -> Result<Formula, Fault> {
        Formula::read_with(text, None)
    }

    /// head
    ///
    /// Args:    text: the left side of a line typed, "f(x)" in "f(x) = x^2"
    /// Returns: the function's name and its letters, when it is a name and letters between brackets
    /// Purpose: a line written f(x) = … is the line f whose formula is x -> … (item 4)
    pub fn head(text: &str) -> Option<(String, Vec<String>)> {
        let chars: Vec<char> = text.chars().collect();
        let word = |at: usize| match token(&chars, at) {
            (Token::Word(word), _, end) if !is_keyword(&word) => Some((word, end)),
            _ => None,
        };
        let (name, end) = word(0)?;
        let (Token::Sign('('), open, mut at) = token(&chars, end) else {
            return None;
        };

        // vec(q) = …, hat(x) = …: a sign written, no function (paper.rs, sign_word)
        if open != end
            || Func::named(&name).is_some_and(|func| func == Func::R2 || !func.gives_way())
            || matches!(
                name.as_str(),
                "vec" | "hat" | "dot" | "grad" | "div" | "curl"
            )
        {
            return None;
        }

        let mut letters = Vec::new();

        loop {
            let (letter, end) = word(at)?;
            letters.push(letter);

            match token(&chars, end) {
                (Token::Sign(',' | ';'), _, next) => at = next,
                (Token::Sign(')'), _, next) if token(&chars, next).0 == Token::End => {
                    return Some((name, letters));
                }
                _ => return None,
            }
        }
    }

    /// Whether it is a function, "x -> x^2" or the derivative of one, "f'", and not a value.
    pub fn is_function(&self) -> bool {
        self.over.is_none()
            && match &self.root {
                Node::Lambda { .. } | Node::Prime(..) => true,
                Node::Call(func, args) if func.is_algebra() => gives_letters(*func, args),
                Node::Call(func, args) => func.fits() || of_a_law(*func, args),
                _ => false,
            }
    }

    /// Whether it draws a plot, once all it reads is known.
    pub fn is_plot(&self) -> bool {
        self.over.is_none()
            && matches!(self.root, Node::Call(func, _) if matches!(func, Func::Plot | Func::Plot3d) || func.draws_lists())
    }

    /// may_plot
    ///
    /// Args:    text: a formula as it is stored
    /// Returns: false when it surely draws nothing: told without reading it, as it is asked of every block changed
    pub fn may_plot(text: &str) -> bool {
        FUNCS
            .iter()
            .filter(|(_, func, _, _)| *func == Func::Plot || func.draws_lists())
            .any(|(name, _, _, _)| text.contains(name))
    }

    /// may_give_function
    ///
    /// Args:    text: a formula as it is stored
    /// Returns: false when it surely is no function that a function of the engine gives, told without reading it
    pub fn may_give_function(text: &str) -> bool {
        ["fit(", "pdf(", "cdf("]
            .iter()
            .any(|name| text.contains(name))
            || FUNCS
                .iter()
                .filter(|(_, func, _, _)| func.is_algebra())
                .any(|(name, _, _, _)| text.starts_with(name))
    }

    /// Whether it ends in true or false, and so is a test.
    pub fn is_test(&self) -> bool {
        self.over.is_some()
            || matches!(
                self.root,
                Node::Binary(Op::Cmp(_) | Op::And | Op::Or, _, _) | Node::Not(_)
            )
    }

    // The same reader for both: `typed` when a person types it (typed.rs), none for what is stored
    pub(crate) fn read_with(text: &str, typed: Option<Typing<'_>>) -> Result<Formula, Fault> {
        let chars: Vec<char> = text.chars().collect();

        // What a piece hides is not typed
        let hidden = chars.iter().filter(|c| is_unseen(**c)).count();

        let long = chars.len() - hidden > MAX_CHARS && !numbers_only(&chars);

        if long || hidden > MAX_CHARS * 10 || chars.len() > MAX_LIST_CHARS {
            return Err(unreadable(
                "A formula has 1 000 characters at most",
                MAX_CHARS,
                chars.len(),
            ));
        }

        let mut reader = Reader {
            chars: &chars,
            at: 0,
            brackets: 0,
            nesting: 0,
            calls: 0,
            toward: false,
            labels: false,
            bars: 0,
            spanning: false,
            own: Vec::new(),
            drawn: false,
            typed,
            leaves: chars.contains(&'\n').then(Vec::new),
        };

        // "= Cables * 3", as typed in a block
        if let (Token::Cmp(Cmp::Eq), _, end) = reader.peek() {
            reader.at = end;
        }

        if let (Token::End, start, end) = reader.peek() {
            return Err(unreadable("The formula is empty", start, end));
        }

        let root = reader.test()?;
        let over = match reader.peek() {
            (Token::Sign(','), _, end) => {
                reader.at = end;
                Some(Box::new(reader.range()?))
            }
            _ => None,
        };

        match reader.peek() {
            (Token::End, _, _) => {}
            (Token::Bad(why), start, end) => return Err(unreadable(&why, start, end)),
            (Token::Sign(')'), start, end) => {
                return Err(unreadable(
                    "A bracket is closed but was never opened",
                    start,
                    end,
                ));
            }
            (_, start, end) => {
                let seen: String = chars[start..end].iter().collect();
                return Err(unreadable(
                    &format!("An operation is missing before {seen}"),
                    start,
                    end,
                ));
            }
        }

        let mut leaves = reader.leaves.take().unwrap_or_default();
        leaves.sort_unstable();
        leaves.dedup();
        let mut breaks: Vec<usize> = chars
            .iter()
            .enumerate()
            .filter(|(_, c)| **c == '\n')
            .map(|(at, _)| leaves.partition_point(|leaf| *leaf < at))
            .filter(|before| *before > 0 && *before < leaves.len())
            .collect();
        breaks.dedup();

        Ok(Formula { root, over, breaks }.scoped())
    }

    /// scoped
    ///
    /// Returns: the formula with each name that is a range's letter, inside that range, made a letter
    /// Purpose: done by `read`; open to the tests that build a formula by hand
    pub fn scoped(mut self) -> Formula {
        let mut letters = Vec::new();

        if let Some(over) = &mut self.over {
            scope(&mut over.from, &mut letters);
            scope(&mut over.to, &mut letters);
            letters.push(over.name.clone());
        }

        scope(&mut self.root, &mut letters);
        self
    }

    /// settle
    ///
    /// Returns: the formula with its names left made constants
    /// Purpose: a stored formula has ids for its lines, so what is still a name is pi, e or g
    pub fn settle(mut self) -> Result<Formula, Fault> {
        let mut fault = None;
        self.keep_letters(&|name| matches!(Const::named(name), None | Some(Const::I)));

        self.each_ref(&mut |reference| {
            let Ref::Name(parts) = reference else {
                return;
            };
            let constant = match parts.as_slice() {
                [one] => Const::named(one),
                _ => None,
            };

            match constant {
                Some(constant) => *reference = Ref::Const(constant),
                None if fault.is_none() => {
                    fault = Some(Fault::NotAName {
                        name: parts.join("."),
                        near: None,
                    });
                }
                None => {}
            }
        });

        match fault {
            Some(fault) => Err(fault),
            None => Ok(self),
        }
    }

    /// keep_letters
    ///
    /// Args:    free: whether a name is nobody's
    /// Purpose: in an algebra function, a letter that no line gives stays one: solve(x^2 = a, x) (item 27)
    pub(crate) fn keep_letters(&mut self, free: &dyn Fn(&str) -> bool) {
        keep_letters(&mut self.root, false, free);
    }

    /// Whether filter or map is given a function written there, "t -> t < 12": its arrow is no sign only written.
    pub fn holds_given_function(&self) -> bool {
        holds_given_function(&self.root)
    }

    /// Whether a part of it is an algebra function's.
    pub fn holds_algebra(&self) -> bool {
        holds_algebra(&self.root)
    }

    /// each_ref
    ///
    /// Args:    visit: called on each name of the formula, which it may change
    pub fn each_ref(&mut self, visit: &mut dyn FnMut(&mut Ref)) {
        if let Some(over) = &mut self.over {
            each_ref(&mut over.from, visit);
            each_ref(&mut over.to, visit);
        }

        each_ref(&mut self.root, visit);
    }

    /// The lines it reads, each once, in the order of their ids.
    pub fn reads(&self) -> Vec<i64> {
        let mut ids = Vec::new();
        let mut copy = self.clone();

        copy.each_ref(&mut |reference| {
            if let Ref::Id(id) = reference {
                ids.push(*id);
            }
        });
        ids.sort_unstable();
        ids.dedup();
        ids
    }

    /// write
    ///
    /// Args:    spell: how a line is written by its id: "{12}" to store, its name to show
    /// Returns: the formula as text, with no more brackets than needed
    pub fn write(&self, spell: &dyn Fn(i64) -> String) -> String {
        self.written(&Spelling {
            line: spell,
            group: &Group::stored,
            typed: false,
        })
    }

    /// written
    ///
    /// Args:    spelling: how its lines and groups are written, and whether as a person types it: "; "
    ///          between values, "3 m/s" for "3 m per s"
    /// Returns: the formula as text
    pub fn written(&self, spelling: &Spelling<'_>) -> String {
        let spelling = Writing {
            as_is: spelling,
            leaves: (!self.breaks.is_empty()).then(RefCell::default),
        };
        let mut out = String::new();
        write(&self.root, &mut out, &spelling);

        if let Some(over) = &self.over {
            out.push_str(spelling.between());
            write_range(over, &mut out, &spelling);
        }

        let leaves = spelling.leaves.map(RefCell::into_inner).unwrap_or_default();

        // From the last one, as each moves what follows it
        for &before in self.breaks.iter().rev() {
            let Some(&end) = before.checked_sub(1).and_then(|at| leaves.get(at)) else {
                continue;
            };
            // The space that comes first, past the brackets that close
            let space = out[end..].find(' ').map_or(end, |space| end + space);
            let next = leaves.get(before).copied().unwrap_or(out.len());

            if space < next {
                out.replace_range(space..=space, "\n");
            } else {
                out.insert(end, '\n');
            }
        }

        out
    }

    /// expand
    ///
    /// Args:    holds: the values a section or a frame holds
    /// Returns: the formula with each group in a function changed for its values, to be calculated
    pub fn expand(mut self, holds: &dyn Fn(Group) -> Vec<Node>) -> Formula {
        expand(&mut self.root, holds);

        if let Some(over) = &mut self.over {
            expand(&mut over.from, holds);
            expand(&mut over.to, holds);
        }

        self
    }

    /// The sections and frames whose values it reads.
    pub fn groups(&self) -> Vec<Group> {
        let mut groups = Vec::new();
        self.clone().each_ref(&mut |read| {
            if let Ref::Group(group) = read {
                groups.push(*group);
            }
        });
        groups
    }

    /// The formula as stored, its lines by their ids.
    pub fn stored(&self) -> String {
        self.write(&|id| format!("{{{id}}}"))
    }
}

/// curve_text
///
/// Args:    source: a curve as a plot was given it; line: how a line is written by its id
/// Returns: its formula, without its letter when it is a function written so: "sin(x)", "f"
pub fn curve_text(source: &Node, line: &dyn Fn(i64) -> String) -> String {
    let spelling = Writing {
        as_is: &Spelling {
            line,
            group: &Group::stored,
            typed: true,
        },
        leaves: None,
    };
    let mut out = String::new();
    let body = match source {
        Node::Lambda { body, .. } => body,
        other => other,
    };
    write(body, &mut out, &spelling);
    out
}

/// Spelling
///
/// Usage:  how a formula is written: each line by its id, each group, and whether as a person types it.
pub struct Spelling<'a> {
    pub line: &'a dyn Fn(i64) -> String,
    pub group: &'a dyn Fn(Group) -> String,
    pub typed: bool,
}

// A formula being written: where each of its values and names ends, when its lines are to be kept
struct Writing<'a, 'b> {
    as_is: &'a Spelling<'b>,
    leaves: Option<RefCell<Vec<usize>>>,
}

impl Writing<'_, '_> {
    fn between(&self) -> &'static str {
        if self.as_is.typed { "; " } else { ", " }
    }

    fn leaf(&self, out: &str) {
        if let Some(leaves) = &self.leaves {
            leaves.borrow_mut().push(out.len());
        }
    }
}

// The functions that take as many values as there are
fn takes_many(func: Func) -> bool {
    FUNCS
        .iter()
        .any(|(_, own, _, most)| *own == func && *most == usize::MAX)
}

fn expand(node: &mut Node, holds: &dyn Fn(Group) -> Vec<Node>) {
    match node {
        Node::Number { .. } | Node::Ref(_) => {}
        Node::Neg(inner) | Node::Not(inner) | Node::Prime(inner, _) => expand(inner, holds),
        Node::List { items, .. } => {
            *items = std::mem::take(items)
                .into_iter()
                .flat_map(|item| match item {
                    Node::Ref(Ref::Group(group)) => holds(group),
                    item => vec![item],
                })
                .collect();
            items.iter_mut().for_each(|item| expand(item, holds));
        }
        Node::Build { body, over, .. } => {
            expand(body, holds);
            expand(over, holds);
        }
        Node::Span { from, to, step } => {
            expand(from, holds);
            expand(to, holds);

            if let Some(step) = step {
                expand(step, holds);
            }
        }
        Node::Index(base, index) => {
            expand(base, holds);
            expand(index, holds);
        }
        Node::Lambda { body, .. } => expand(body, holds),
        Node::Apply(callee, args) => {
            expand(callee, holds);
            args.iter_mut().for_each(|arg| expand(arg, holds));
        }
        Node::Binary(_, left, right) => {
            expand(left, holds);
            expand(right, holds);
        }
        Node::Sum { body, range } => {
            expand(&mut range.from, holds);
            expand(&mut range.to, holds);
            expand(body, holds);
        }
        Node::Call(func, args) => {
            if takes_many(*func) {
                *args = std::mem::take(args)
                    .into_iter()
                    .flat_map(|arg| match arg {
                        Node::Ref(Ref::Group(group)) => holds(group),
                        arg => vec![arg],
                    })
                    .collect();

                // Nothing there yet: its total is 0, whatever the unit of what comes
                if args.is_empty() && matches!(func, Func::Sum | Func::Count) {
                    *node = Node::Neg(Box::new(Node::Number {
                        value: 0.0,
                        unit: None,
                        percent: false,
                    }));
                    return;
                }
            }

            args.iter_mut().for_each(|arg| expand(arg, holds));
        }
    }
}

pub(crate) fn unreadable(why: &str, start: usize, end: usize) -> Fault {
    Fault::Unreadable {
        why: why.to_owned(),
        start,
        end,
    }
}

fn scope(node: &mut Node, letters: &mut Vec<String>) {
    match node {
        Node::Ref(reference) => {
            if let Ref::Name(parts) = reference
                && let [one] = parts.as_slice()
                && letters.contains(one)
            {
                *reference = Ref::Local(one.clone());
            }
        }
        Node::Number { .. } => {}
        Node::Neg(inner) | Node::Not(inner) | Node::Prime(inner, _) => scope(inner, letters),
        Node::Binary(_, left, right) | Node::Index(left, right) => {
            scope(left, letters);
            scope(right, letters);
        }
        Node::Call(_, args) | Node::List { items: args, .. } => {
            args.iter_mut().for_each(|arg| scope(arg, letters));
        }
        Node::Apply(callee, args) => {
            scope(callee, letters);
            args.iter_mut().for_each(|arg| scope(arg, letters));
        }
        Node::Span { from, to, step } => {
            scope(from, letters);
            scope(to, letters);

            if let Some(step) = step {
                scope(step, letters);
            }
        }
        Node::Build { body, name, over } => {
            scope(over, letters);
            letters.push(name.clone());
            scope(body, letters);
            letters.pop();
        }
        // A function's letters are its own: x in f does not read a line x (item 4)
        Node::Lambda { letters: own, body } => {
            let before = letters.len();
            letters.extend(own.iter().cloned());
            scope(body, letters);
            letters.truncate(before);
        }
        Node::Sum { body, range } => {
            scope(&mut range.from, letters);
            scope(&mut range.to, letters);
            letters.push(range.name.clone());
            scope(body, letters);
            letters.pop();
        }
    }
}

// Whether what an algebra function gives is a function of its letters, as far as it is written
fn gives_letters(func: Func, args: &[Node]) -> bool {
    let bounded = matches!(args.get(1), Some(Node::Binary(_, _, range)) if matches!(**range, Node::Span { .. }));
    !matches!(func, Func::Solve | Func::Nsolve | Func::Limit) && !bounded
}

fn keep_letters(node: &mut Node, inside: bool, free: &dyn Fn(&str) -> bool) {
    match node {
        Node::Ref(reference) => {
            if inside
                && let Ref::Name(parts) = reference
                && let [name] = parts.as_slice()
                && free(name)
            {
                *reference = match Const::named(name) {
                    Some(Const::I) => Ref::Const(Const::I),
                    _ => Ref::Local(name.clone()),
                };
            }
        }
        Node::Number { .. } => {}
        Node::Call(func, args) => {
            let inside = inside || func.is_algebra();

            // solve(i^2 = 4), derive(i^2): i is the letter it is about, being the only one there is
            if args.len() == 1 && func.is_about_a_letter() && free("i") && only_i(&args[0], free) {
                scope(&mut args[0], &mut vec!["i".to_owned()]);
            }

            args.iter_mut()
                .for_each(|arg| keep_letters(arg, inside, free));
        }
        Node::Neg(inner) | Node::Not(inner) | Node::Prime(inner, _) => {
            keep_letters(inner, inside, free)
        }
        Node::Lambda { body, .. } => keep_letters(body, inside, free),
        Node::Binary(_, left, right) | Node::Index(left, right) => {
            keep_letters(left, inside, free);
            keep_letters(right, inside, free);
        }
        Node::List { items, .. } => items
            .iter_mut()
            .for_each(|item| keep_letters(item, inside, free)),
        Node::Apply(callee, args) => {
            keep_letters(callee, inside, free);
            args.iter_mut()
                .for_each(|arg| keep_letters(arg, inside, free));
        }
        Node::Span { from, to, step } => {
            keep_letters(from, inside, free);
            keep_letters(to, inside, free);

            if let Some(step) = step {
                keep_letters(step, inside, free);
            }
        }
        Node::Build { body, over, .. } => {
            keep_letters(body, inside, free);
            keep_letters(over, inside, free);
        }
        Node::Sum { body, range } => {
            keep_letters(body, inside, free);
            keep_letters(&mut range.from, inside, free);
            keep_letters(&mut range.to, inside, free);
        }
    }
}

fn holds_given_function(node: &Node) -> bool {
    match node {
        Node::Call(func, args) => {
            (matches!(func, Func::Filter | Func::Map)
                && matches!(args.get(1), Some(Node::Lambda { .. })))
                || args.iter().any(holds_given_function)
        }
        Node::Neg(inner) | Node::Not(inner) => holds_given_function(inner),
        Node::Binary(_, left, right) | Node::Index(left, right) => {
            holds_given_function(left) || holds_given_function(right)
        }
        Node::List { items, .. } => items.iter().any(holds_given_function),
        Node::Build { body, over, .. } => holds_given_function(body) || holds_given_function(over),
        Node::Sum { body, .. } => holds_given_function(body),
        Node::Apply(callee, args) => {
            holds_given_function(callee) || args.iter().any(holds_given_function)
        }
        _ => false,
    }
}

impl Node {
    /// Whether the imaginary unit is written in it.
    pub(crate) fn writes_i(&self) -> bool {
        let mut found = false;
        each_ref(&mut self.clone(), &mut |reference| {
            found |= matches!(reference, Ref::Const(Const::I));
        });
        found
    }
}

// Whether i is the one name of a formula that is nobody's
fn only_i(node: &Node, free: &dyn Fn(&str) -> bool) -> bool {
    let (mut met, mut others) = (false, false);
    each_ref(&mut node.clone(), &mut |reference| match reference {
        Ref::Name(parts) => match parts.as_slice() {
            [one] if one == "i" => met = true,
            [one] => others |= free(one),
            _ => {}
        },
        Ref::Local(_) => others = true,
        _ => {}
    });
    met && !others
}

fn holds_algebra(node: &Node) -> bool {
    match node {
        Node::Call(func, args) => func.is_algebra() || args.iter().any(holds_algebra),
        Node::Number { .. } | Node::Ref(_) => false,
        Node::Neg(inner) | Node::Not(inner) | Node::Prime(inner, _) => holds_algebra(inner),
        Node::Lambda { body, .. } | Node::Build { body, .. } => holds_algebra(body),
        Node::Sum { body, range } => {
            matches!(range.to, Node::Ref(Ref::Const(Const::Infinity))) || holds_algebra(body)
        }
        Node::Binary(_, left, right) | Node::Index(left, right) => {
            holds_algebra(left) || holds_algebra(right)
        }
        Node::List { items, .. } => items.iter().any(holds_algebra),
        Node::Apply(callee, args) => holds_algebra(callee) || args.iter().any(holds_algebra),
        Node::Span { .. } => false,
    }
}

// The letters an algebra function is about, as they are written after its formula, are its own in all of it
fn about(args: &mut [Node]) {
    let name = |node: &Node| match node {
        Node::Ref(Ref::Name(parts)) if parts.len() == 1 => Some(parts[0].clone()),
        _ => None,
    };
    let mut own: Vec<String> = Vec::new();

    for arg in args.iter().skip(1) {
        match arg {
            Node::Binary(Op::Cmp(_), left, _) => own.extend(name(left)),
            Node::Lambda { letters, .. } => own.extend(letters.iter().cloned()),
            Node::List { items, .. } => own.extend(items.iter().filter_map(name)),
            other => own.extend(name(other)),
        }
    }

    args.iter_mut().for_each(|arg| scope(arg, &mut own));
}

fn each_ref(node: &mut Node, visit: &mut dyn FnMut(&mut Ref)) {
    match node {
        Node::Ref(reference) => visit(reference),
        Node::Number { .. } => {}
        Node::Neg(inner) | Node::Not(inner) | Node::Prime(inner, _) => each_ref(inner, visit),
        Node::Lambda { body: inner, .. } => each_ref(inner, visit),
        Node::Binary(_, left, right) | Node::Index(left, right) => {
            each_ref(left, visit);
            each_ref(right, visit);
        }
        Node::Call(_, args) | Node::List { items: args, .. } => {
            args.iter_mut().for_each(|arg| each_ref(arg, visit));
        }
        Node::Apply(callee, args) => {
            each_ref(callee, visit);
            args.iter_mut().for_each(|arg| each_ref(arg, visit));
        }
        Node::Span { from, to, step } => {
            each_ref(from, visit);
            each_ref(to, visit);

            if let Some(step) = step {
                each_ref(step, visit);
            }
        }
        Node::Build { body, over, .. } => {
            each_ref(over, visit);
            each_ref(body, visit);
        }
        Node::Sum { body, range } => {
            each_ref(&mut range.from, visit);
            each_ref(&mut range.to, visit);
            each_ref(body, visit);
        }
    }
}

pub(crate) fn is_keyword(word: &str) -> bool {
    matches!(word, "and" | "or" | "not")
}

pub(crate) struct Reader<'a> {
    pub(crate) chars: &'a [char],
    pub(crate) at: usize,
    brackets: usize,
    nesting: usize,
    /// The functions' brackets around, where a comma separates.
    pub(crate) calls: usize,
    /// Whether where a limit goes is read, whose side may come last: "x -> 0+".
    toward: bool,
    /// Whether the list that comes may be the labels of bars or of a pie, where "and" is a word: "Salt and pepper".
    labels: bool,
    /// The bars opened and not closed, |x|.
    pub(crate) bars: usize,
    /// Whether the end of a range is read, after which "step" is a word of the range, not of a name.
    pub(crate) spanning: bool,
    /// The letters of the functions around, which are never units: "t -> 2t" is twice t, not two tonnes.
    pub(crate) own: Vec<String>,
    /// Whether what is read is drawn by a plot, whose letters leave "9.81 m/s^2" its unit.
    drawn: bool,
    /// Set when a person types the formula: what is read then is told in typed.rs.
    pub(crate) typed: Option<Typing<'a>>,
    /// Where each value and name starts, when the formula has several lines.
    pub(crate) leaves: Option<Vec<usize>>,
}

impl<'a> Reader<'a> {
    /// A reader that stands somewhere in a formula a person types.
    pub(crate) fn standing(
        chars: &'a [char],
        at: usize,
        calls: usize,
        typing: Typing<'a>,
    ) -> Reader<'a> {
        Reader {
            chars,
            at,
            brackets: 0,
            nesting: 0,
            calls,
            toward: false,
            labels: false,
            bars: 0,
            spanning: false,
            own: Vec::new(),
            drawn: false,
            typed: Some(typing),
            leaves: None,
        }
    }
}

impl Reader<'_> {
    fn leaf(&mut self, start: usize) {
        if let Some(leaves) = &mut self.leaves {
            leaves.push(start);
        }
    }

    /// Passes the number, or the list, where it stands, its unit or its percent sign with it.
    pub(crate) fn one_number(&mut self) -> Result<(), Fault> {
        self.atom().map(|_| ())
    }

    pub(crate) fn peek(&self) -> (Token, usize, usize) {
        let (next, start, end) = token(self.chars, self.at);
        let next = match next {
            Token::Sign(';') if self.typed.is_some() => Token::Sign(','),
            Token::Sign(c @ (';' | '|')) if self.typed.is_none() => {
                Token::Bad(format!("{c} cannot be read in a formula"))
            }
            next => next,
        };
        (next, start, end)
    }

    /// The same reader, to look ahead with.
    pub(crate) fn copy(&self) -> Reader<'_> {
        Reader {
            chars: self.chars,
            at: self.at,
            brackets: self.brackets,
            nesting: self.nesting,
            calls: self.calls,
            toward: false,
            labels: false,
            bars: self.bars,
            spanning: self.spanning,
            own: self.own.clone(),
            drawn: self.drawn,
            typed: self.typed,
            leaves: None,
        }
    }

    fn bump(&mut self) -> (Token, usize, usize) {
        let next = self.peek();
        self.at = next.2;
        next
    }

    fn text(&self, start: usize, end: usize) -> String {
        self.chars[start..end].iter().collect()
    }

    fn deeper(&mut self, start: usize) -> Result<(), Fault> {
        self.nesting += 1;

        if self.nesting > MAX_NESTING {
            return Err(unreadable(
                "The formula is nested too deeply",
                start,
                start + 1,
            ));
        }

        Ok(())
    }

    fn bracket(&mut self, start: usize) -> Result<(), Fault> {
        self.brackets += 1;

        if self.brackets > MAX_BRACKETS {
            return Err(unreadable(
                "A formula has 64 levels of brackets at most",
                start,
                start + 1,
            ));
        }

        Ok(())
    }

    fn close(&mut self, opened: usize) -> Result<(), Fault> {
        match self.bump() {
            (Token::Sign(')'), _, _) => {
                self.brackets -= 1;
                Ok(())
            }
            // Forgotten at the end: closed there, as Excel does
            (Token::End, _, _) if self.typed.is_some() => {
                self.brackets -= 1;
                Ok(())
            }
            (Token::End, _, _) => Err(unreadable("A bracket is never closed", opened, opened + 1)),
            (_, start, end) => {
                let seen = self.text(start, end);
                Err(unreadable(
                    &format!("A bracket should be closed before {seen}"),
                    start,
                    end,
                ))
            }
        }
    }

    fn word_is(&self, keyword: &str) -> Option<usize> {
        match self.peek() {
            (Token::Word(word), _, end)
                if word == keyword || (self.loud(&word) && word.to_lowercase() == keyword) =>
            {
                Some(end)
            }
            _ => None,
        }
    }

    fn test(&mut self) -> Result<Node, Fault> {
        if let Some((letters, end)) = self.lambda_comes() {
            self.deeper(self.at)?;
            self.at = end;
            let before = self.own.len();
            self.own.extend(letters.iter().cloned());
            let body = self.test();
            self.own.truncate(before);
            let body = body?;
            self.nesting -= 1;
            return Ok(Node::Lambda {
                letters,
                body: Box::new(body),
            });
        }

        let mut left = self.and()?;

        while let Some(end) = self.word_is("or") {
            self.at = end;
            let right = self.and()?;
            left = Node::Binary(Op::Or, Box::new(left), Box::new(right));
        }

        Ok(left)
    }

    fn and(&mut self) -> Result<Node, Fault> {
        let mut left = self.not()?;

        while let Some(end) = self.word_is("and") {
            self.at = end;
            let right = self.not()?;
            left = Node::Binary(Op::And, Box::new(left), Box::new(right));
        }

        Ok(left)
    }

    fn not(&mut self) -> Result<Node, Fault> {
        let Some(end) = self.word_is("not") else {
            return self.compare();
        };

        self.deeper(self.at)?;
        self.at = end;
        let inner = self.not()?;
        self.nesting -= 1;
        Ok(Node::Not(Box::new(inner)))
    }

    // Whether a function's letters come next, then its arrow: "x ->" or "(x, y) ->"; where its formula starts
    fn lambda_comes(&self) -> Option<(Vec<String>, usize)> {
        let letter = |token: Token| match token {
            Token::Word(word) if !is_keyword(&word) => Some(word),
            _ => None,
        };
        let (first, _, end) = token(self.chars, self.at);

        if let Token::Sign('(') = first {
            let mut letters = Vec::new();
            let mut at = end;

            loop {
                let (word, _, end) = token(self.chars, at);
                letters.push(letter(word)?);

                match token(self.chars, end) {
                    (Token::Sign(',' | ';'), _, next) => at = next,
                    (Token::Sign(')'), _, next) => {
                        return match token(self.chars, next) {
                            (Token::Arrow, _, after) => Some((letters, after)),
                            _ => None,
                        };
                    }
                    _ => return None,
                }
            }
        }

        let word = letter(first)?;

        match token(self.chars, end) {
            (Token::Arrow, _, after) => Some((vec![word], after)),
            _ => None,
        }
    }

    fn compare(&mut self) -> Result<Node, Fault> {
        let left = self.span()?;
        let (Token::Cmp(cmp), _, end) = self.peek() else {
            return Ok(left);
        };

        self.at = end;
        let right = self.span()?;

        if let (Token::Cmp(_), start, end) = self.peek() {
            return Err(unreadable(
                "Compare two values at a time, and join the tests with and",
                start,
                end,
            ));
        }

        Ok(Node::Binary(Op::Cmp(cmp), Box::new(left), Box::new(right)))
    }

    // A range of values, "1..10" or "0..1 step 0.1", or a sum alone
    fn span(&mut self) -> Result<Node, Fault> {
        let from = self.sum()?;
        let (Token::Through, _, end) = self.peek() else {
            return Ok(from);
        };

        self.at = end;
        let spanning = std::mem::replace(&mut self.spanning, true);
        let to = self.sum();
        self.spanning = spanning;
        let to = to?;
        let step = match self.word_is("step") {
            Some(end) => {
                self.at = end;
                Some(Box::new(self.sum()?))
            }
            None => None,
        };

        Ok(Node::Span {
            from: Box::new(from),
            to: Box::new(to),
            step,
        })
    }

    /// Whether a word is the "step" of the range being read.
    pub(crate) fn is_step(&self, word: &str) -> bool {
        self.spanning && word == "step"
    }

    fn sum(&mut self) -> Result<Node, Fault> {
        let mut left = self.product()?;

        loop {
            let op = match self.peek() {
                (Token::Sign('+' | '-'), _, end)
                    if self.toward && matches!(token(self.chars, end).0, Token::Sign(')')) =>
                {
                    return Ok(left);
                }
                (Token::Sign('+'), _, _) => Op::Add,
                (Token::Sign('-'), _, _) => Op::Sub,
                _ => return Ok(left),
            };

            self.bump();
            let right = self.product()?;
            left = Node::Binary(op, Box::new(left), Box::new(right));
        }
    }

    fn product(&mut self) -> Result<Node, Fault> {
        let mut left = self.unary()?;

        loop {
            let op = match self.peek() {
                (Token::Sign('*'), _, _) => Op::Mul,
                (Token::Sign('/'), _, _) => Op::Div,
                // "A R": multiplied, the sign left out
                _ if self.starts_factor() => {
                    let right = self.factor()?;
                    left = Node::Binary(Op::Mul, Box::new(left), Box::new(right));
                    continue;
                }
                _ => return Ok(left),
            };

            self.bump();
            let right = self.unary()?;
            left = Node::Binary(op, Box::new(left), Box::new(right));
        }
    }

    fn unary(&mut self) -> Result<Node, Fault> {
        match self.peek() {
            (Token::Sign('-'), start, end) => {
                self.deeper(start)?;
                self.at = end;
                let inner = self.unary()?;
                self.nesting -= 1;
                Ok(Node::Neg(Box::new(inner)))
            }
            (Token::Sign('+'), start, end) => {
                self.deeper(start)?;
                self.at = end;
                let inner = self.unary();
                self.nesting -= 1;
                inner
            }
            _ => self.factor(),
        }
    }

    // What is written side by side without a space holds tighter than a division: V^2/2g is over 2g
    fn factor(&mut self) -> Result<Node, Fault> {
        let mut left = self.power()?;

        while self.follows_closely() && self.starts_factor() {
            let right = self.power()?;
            left = Node::Binary(Op::Mul, Box::new(left), Box::new(right));
        }

        Ok(left)
    }

    fn power(&mut self) -> Result<Node, Fault> {
        let base = self.raised()?;
        let (Token::Sign('^'), start, end) = self.peek() else {
            return Ok(base);
        };

        self.deeper(start)?;
        self.at = end;
        let exponent = self.unary()?;
        self.nesting -= 1;
        Ok(Node::Binary(Op::Pow, Box::new(base), Box::new(exponent)))
    }

    // A value with raised figures after it: n²
    fn raised(&mut self) -> Result<Node, Fault> {
        let mut value = self.atom()?;

        // Times[1]: an index right after a value
        while self.chars.get(self.at) == Some(&'[') {
            let open = self.at;
            self.at += 1;
            self.bracket(open)?;
            self.calls += 1;
            let bars = std::mem::take(&mut self.bars);
            let index = self.test();
            self.bars = bars;
            self.calls -= 1;
            let index = index?;
            self.close_square(open)?;
            value = Node::Index(Box::new(value), Box::new(index));
        }

        while let (Token::Sign('!'), _, end) = self.peek() {
            self.at = end;
            value = Node::Call(Func::Fact, vec![value]);
        }

        match self.peek() {
            (Token::Raised(power), start, end) => {
                self.leaf(start);
                self.at = end;
                Ok(Node::Binary(
                    Op::Pow,
                    Box::new(value),
                    Box::new(Node::Number {
                        value: f64::from(power),
                        unit: None,
                        percent: false,
                    }),
                ))
            }
            _ => Ok(value),
        }
    }

    fn atom(&mut self) -> Result<Node, Fault> {
        let (next, start, end) = self.peek();

        match next {
            Token::Number { value, .. } => {
                let (value, end) = if self.typed.is_some() {
                    self.figure(start, end, value)?
                } else {
                    (value, end)
                };
                self.at = end;
                self.leaf(start);
                self.number(value, start, end)
            }
            Token::Word(_) if self.typed.is_some() && self.called_at(start).is_some() => {
                let Some((what, name_end, open)) = self.called_at(start) else {
                    return Err(unreadable(ENDS_SOON, start, end));
                };
                let name = self.text(start, name_end);
                self.at = open + 1;
                self.call(what, &name, start, open)
            }
            Token::Word(ref word) if is_keyword(word) => Err(unreadable(
                &format!("A value is missing before {word}"),
                start,
                end,
            )),
            Token::Word(_) | Token::Quoted(_) => {
                if self.typed.is_some() {
                    let parts = self.typed_name()?;
                    return self.typed_ref(parts, start);
                }

                let parts = self.name()?;
                self.call_or_name(parts, start)
            }
            Token::Id(id) => {
                self.leaf(start);
                self.at = end;
                // As stored, a line right before a bracket is called; as typed, only a function's
                let calls = self
                    .typed
                    .is_none_or(|typed| typed.names.is_function_id(id));
                self.applied(Node::Ref(Ref::Id(id)), calls)
            }
            Token::Sign('[') => {
                self.at = end;
                self.list(start)
            }
            Token::Group(group) => {
                self.leaf(start);
                self.at = end;
                Ok(Node::Ref(Ref::Group(group)))
            }
            Token::Sign('(') => {
                self.at = end;
                self.bracket(start)?;
                let bars = std::mem::take(&mut self.bars);
                let inner = self.test()?;
                self.bars = bars;
                self.close(start)?;
                Ok(inner)
            }
            // |x|
            Token::Sign('|') if self.typed.is_some() => {
                self.deeper(start)?;
                self.at = end;
                self.bars += 1;
                let inner = self.test()?;
                self.bars -= 1;
                self.nesting -= 1;

                match self.peek() {
                    (Token::Sign('|'), _, end) => {
                        self.at = end;
                        Ok(Node::Call(Func::Abs, vec![inner]))
                    }
                    (Token::End, _, _) => Err(unreadable(BAR_OPEN, start, end)),
                    (_, start, end) => Err(unreadable(BAR_OPEN, start, end)),
                }
            }
            Token::Root => {
                self.deeper(start)?;
                self.at = end;
                let inner = self.raised()?;
                self.nesting -= 1;
                Ok(Node::Call(Func::Sqrt, vec![inner]))
            }
            Token::Sign(')') => Err(unreadable(
                "A bracket is closed but was never opened",
                start,
                end,
            )),
            Token::End => Err(unreadable(ENDS_SOON, start, end)),
            Token::Bad(why) => Err(unreadable(&why, start, end)),
            _ => {
                let seen = self.text(start, end);
                Err(unreadable(
                    &format!("A value is missing before {seen}"),
                    start,
                    end,
                ))
            }
        }
    }

    // What follows a value without a space: the primes of a derivative, f'', and the brackets of a call,
    // f(2), when `calls` says it may be called
    fn applied(&mut self, mut node: Node, calls: bool) -> Result<Node, Fault> {
        let (primes, end) = primes_at(self.chars, self.at);
        self.at = end;

        if primes > 0 {
            node = Node::Prime(Box::new(node), primes);
        }

        if (primes == 0 && !calls) || self.chars.get(self.at) != Some(&'(') {
            return Ok(node);
        }

        let open = self.at;
        self.at += 1;
        self.bracket(open)?;
        self.calls += 1;
        let bars = std::mem::take(&mut self.bars);
        let mut args = Vec::new();

        if !matches!(self.peek(), (Token::Sign(')') | Token::End, _, _)) {
            loop {
                match self.test() {
                    Ok(arg) => args.push(arg),
                    Err(fault) => {
                        self.bars = bars;
                        self.calls -= 1;
                        return Err(fault);
                    }
                }

                match self.peek() {
                    (Token::Sign(','), _, end) => self.at = end,
                    _ => break,
                }
            }
        }

        self.bars = bars;
        self.calls -= 1;
        self.close(open)?;
        Ok(Node::Apply(Box::new(node), args))
    }

    // A list written, after its bracket: [a, b, c] and its unit, or [k^2, k = 1..10]
    fn list(&mut self, open: usize) -> Result<Node, Fault> {
        self.bracket(open)?;
        self.calls += 1;
        let bars = std::mem::take(&mut self.bars);
        let read = self.items();
        self.bars = bars;
        self.calls -= 1;
        let (mut items, build) = read?;
        self.close_square(open)?;

        if let Some((name, over)) = build {
            return Ok(Node::Build {
                body: Box::new(items.pop().unwrap_or(Node::Number {
                    value: 0.0,
                    unit: None,
                    percent: false,
                })),
                name,
                over: Box::new(over),
            });
        }

        // [12.1, 11.8] s: the rule is that of one number (docs/specs/plots-and-algebra.md, item 2), but that values
        // which have their unit take no other, and what follows them multiplies
        let end = self.at;
        let multiplies = items.iter().any(has_unit)
            && matches!((token(self.chars, end).0, self.typed), (Token::Word(word), Some(typed))
                if typed.names.knows(std::slice::from_ref(&word), typed.here));
        let unit = if multiplies {
            None
        } else {
            match self.unit_after(open, end)? {
                (_, true) => Unit::read("%")?.map(Arc::new),
                (unit, _) => unit,
            }
        };

        Ok(Node::List { items, unit })
    }

    // The values of a list up to its closing bracket, or its formula and its letter's range
    #[allow(clippy::type_complexity)]
    fn items(&mut self) -> Result<(Vec<Node>, Option<(String, Node)>), Fault> {
        let labels = std::mem::take(&mut self.labels);
        let mut items = Vec::new();

        if matches!(self.peek(), (Token::Sign(']') | Token::End, _, _)) {
            return Ok((items, None));
        }

        loop {
            if items.len() == 1 && self.range_comes() {
                let (Token::Word(name), _, _) = self.bump() else {
                    return Ok((items, None));
                };
                self.bump();
                let over = self.span()?;
                return Ok((items, Some((name, over))));
            }

            items.push(match labels.then(|| self.label_comes()).flatten() {
                Some((words, end)) => {
                    self.leaf(self.peek().1);
                    self.at = end;
                    Node::Ref(Ref::Name(vec![words]))
                }
                None => self.test()?,
            });

            match self.peek() {
                (Token::Sign(','), _, end) => self.at = end,
                _ => return Ok((items, None)),
            }
        }
    }

    // A label with a word of logic, which is a word there: its words alone, up to the next one, and where it ends
    fn label_comes(&self) -> Option<(String, usize)> {
        let mut words = Vec::new();
        let mut logic = false;
        let mut at = self.at;

        loop {
            let (next, start, end) = token(self.chars, at);

            match next {
                Token::Word(word) => logic |= is_keyword(&word) || self.loud(&word),
                Token::Number { whole: true, .. } if !words.is_empty() => {}
                Token::Sign(',' | ';' | ']') | Token::End if logic => {
                    return Some((words.join(" "), at));
                }
                _ => return None,
            }

            words.push(self.text(start, end));
            at = end;
        }
    }

    // A square bracket closed, as `close` does a round one
    fn close_square(&mut self, opened: usize) -> Result<(), Fault> {
        match self.bump() {
            (Token::Sign(']'), _, _) => {
                self.brackets -= 1;
                Ok(())
            }
            (Token::End, _, _) if self.typed.is_some() => {
                self.brackets -= 1;
                Ok(())
            }
            (Token::End, _, _) => Err(unreadable(
                "A square bracket is never closed",
                opened,
                opened + 1,
            )),
            (_, start, end) => {
                let seen = self.text(start, end);
                Err(unreadable(
                    &format!("A square bracket should be closed before {seen}"),
                    start,
                    end,
                ))
            }
        }
    }

    // A number, then its unit or its percent sign
    fn number(&mut self, value: f64, start: usize, end: usize) -> Result<Node, Fault> {
        let (unit, percent) = self.unit_after(start, end)?;
        Ok(Node::Number {
            value,
            unit,
            percent,
        })
    }

    // Whether a letter of its own that follows a number is a unit all the same, being over another one: "9.81 m/s^2" in
    // what is drawn along a letter m (docs/specs/formulas-for-people.md, item 27). Not right after the number, 2t/h, nor
    // over a letter or a line that divides
    fn unit_over_another(&self, end: usize) -> bool {
        let Ok(Some((unit, after))) = read_at(self.chars, end, false) else {
            return false;
        };

        // "m per s", as it is kept: nothing else is written so
        if self
            .text(end, after)
            .split_whitespace()
            .any(|word| word == "per")
        {
            return true;
        }

        self.drawn
            && self.chars.get(end).is_some_and(|c| c.is_whitespace())
            && self.typed.is_some_and(|typed| {
                under_at(self.chars, after, Some(&unit)).is_some_and(|(_, name, _)| {
                    !self.own.contains(&name) && !typed.names.knows(&[name], typed.here)
                })
            })
    }

    // What follows a number or a list, from `start` to `end`, where the reader stands: its unit, or whether it is
    // in per cent
    fn unit_after(&mut self, start: usize, end: usize) -> Result<(Option<Held>, bool), Fault> {
        let no_unit = matches!(token(self.chars, end).0, Token::Word(ref word)
            if self.is_step(word) || (self.own.contains(word) && !self.unit_over_another(end)));
        let unit = if no_unit || (self.typed.is_some() && self.unit_is_letter(start, end)) {
            Ok(None)
        } else {
            read_at(self.chars, end, false)
        };
        // "3 m/s" and "180 /min", as a person writes them
        let unit = match unit {
            Ok(unit) if self.typed.is_some() => {
                let from = unit.as_ref().map_or(end, |(_, after)| *after);
                Ok(
                    match under_at(self.chars, from, unit.as_ref().map(|(unit, _)| unit)) {
                        Some((under, name, after))
                            if unit.is_some() || self.divides_by_unit(end, &name) =>
                        {
                            Some((under, after))
                        }
                        _ => unit,
                    },
                )
            }
            unit => unit,
        };

        match unit {
            // "3 x": no unit, so a name it multiplies
            Err(ref fault) if self.typed.is_some() && self.unit_is_name(end, fault) => {
                Ok((None, false))
            }
            Ok(Some((unit, after))) => {
                self.at = after;
                Ok((Some(Arc::new(unit)), false))
            }
            Ok(None) => {
                let percent = matches!(self.peek(), (Token::Percent, _, _));

                if percent {
                    self.bump();
                }

                Ok((None, percent))
            }
            Err(UnitFault::Unknown {
                word,
                start: from,
                end: to,
            }) => {
                let number = self.text(start, end);
                Err(unreadable(
                    &format!("{word} is not a unit. To multiply, write {number} * {word}"),
                    from,
                    to,
                ))
            }
            Err(UnitFault::Unfinished { at }) => Err(unreadable(
                "A unit is unfinished",
                at.min(self.chars.len()),
                (at + 1).min(self.chars.len()),
            )),
        }
    }

    // A name: words side by side, or one between quotes, the parts joined by points
    fn name(&mut self) -> Result<Vec<String>, Fault> {
        self.name_until(usize::MAX)
    }

    // A name, its words read up to a place
    pub(crate) fn name_until(&mut self, last: usize) -> Result<Vec<String>, Fault> {
        let mut parts = Vec::new();

        loop {
            let part = match self.bump() {
                (Token::Quoted(name), _, _) => name,
                (Token::Word(first), _, _) => {
                    let mut words = vec![first];

                    loop {
                        match self.peek() {
                            (Token::Word(word), _, end)
                                if !is_keyword(&word) && !self.is_step(&word) && end <= last =>
                            {
                                words.push(word);
                                self.at = end;
                            }
                            (Token::Number { whole: true, .. }, start, end) if end <= last => {
                                words.push(self.text(start, end));
                                self.at = end;
                            }
                            _ => break,
                        }
                    }

                    words.join(" ")
                }
                (_, start, end) => {
                    return Err(unreadable("A name is missing after the point", start, end));
                }
            };

            parts.push(part);

            match self.peek() {
                (Token::Dot, _, end) => self.at = end,
                _ => return Ok(parts),
            }
        }
    }

    fn call_or_name(&mut self, parts: Vec<String>, start: usize) -> Result<Node, Fault> {
        let (Token::Sign('('), open, after) = self.peek() else {
            self.leaf(start);
            return self.applied(Node::Ref(Ref::Name(parts)), false);
        };
        let name = parts.join(".");

        // f(2): a name right before its bracket that is no function of the engine is a line's
        if open == self.at && Func::named(&name).is_none() {
            self.leaf(start);
            return self.applied(Node::Ref(Ref::Name(parts)), true);
        }

        let Some(func) = Func::named(&name) else {
            return Err(unreadable(
                &format!("{name} is not a function. To multiply, write {name} * (…)"),
                start,
                after,
            ));
        };
        let what = if func == Func::Sum {
            Called::Sum
        } else {
            Called::Func(func)
        };

        self.at = after;
        self.call(what, &name, start, open)
    }

    // A name as typed, multiplied by a bracket right after it: "k(a + b)". A word nobody has made is rather a
    // function mistyped
    fn typed_ref(&mut self, parts: Vec<String>, start: usize) -> Result<Node, Fault> {
        let called = matches!(self.peek(), (Token::Sign('('), open, _) if open == self.at);
        let primed = self.chars.get(self.at).copied().is_some_and(is_prime_sign);

        // f(2) when f is a function, f'(2) whatever f is
        if primed || (called && self.is_function(&parts)) {
            self.leaf(start);
            return self.applied(Node::Ref(Ref::Name(parts)), true);
        }

        if called && !self.may_multiply(&parts) {
            return Err(unreadable(
                &format!("{} is not a function", parts.join(".")),
                start,
                self.at,
            ));
        }

        self.leaf(start);
        Ok(Node::Ref(Ref::Name(parts)))
    }

    // What is between a function's brackets, the first one read
    fn call(&mut self, what: Called, name: &str, start: usize, open: usize) -> Result<Node, Fault> {
        self.bracket(open)?;
        self.calls += 1;
        let bars = std::mem::take(&mut self.bars);
        let mut args = Vec::new();
        let mut range = None;
        let mut ranges = Vec::new();
        let outer = self.own.len();
        let drawn = self.drawn;

        // "int(2x; x = 0..1)": the letters it is about are no units in it
        let algebra = matches!(what, Called::Func(func) if func.is_algebra() || func == Func::Floor)
            || (what == Called::Func(Func::Diff) && !matches!(self.peek().0, Token::Sign('[')));

        if algebra {
            self.own.extend(self.letters_about());
        }

        if !matches!(self.peek(), (Token::Sign(')') | Token::End, _, _)) {
            loop {
                if what == Called::Sum && args.len() == 1 && self.range_comes() {
                    range = Some(Box::new(self.range()?));
                    break;
                }

                let draws = matches!(what, Called::Func(Func::Plot | Func::Plot3d | Func::Polar));
                self.drawn = draws || (drawn && !algebra);

                // "x = 0..10" is a range, "x = 3" the line where it holds
                if draws && !args.is_empty() && self.range_comes() && self.through_comes() {
                    ranges.push(self.range()?);

                    match self.peek() {
                        (Token::Sign(','), _, end) => {
                            self.at = end;
                            continue;
                        }
                        _ => break,
                    }
                }

                if draws {
                    let before = self.own.len();
                    self.own.extend(self.letters_drawn());
                    let part = if what == Called::Func(Func::Plot3d) && self.pair_comes() {
                        self.triple()
                    } else if what == Called::Func(Func::Plot) && self.pair_comes() {
                        self.pair()
                    } else {
                        self.test()
                    };
                    self.own.truncate(before);
                    args.push(part?);

                    match self.peek() {
                        (Token::Sign(','), _, end) => {
                            self.at = end;
                            continue;
                        }
                        _ => break,
                    }
                }

                if what == Called::Func(Func::Scatter) && args.len() == 2 {
                    args.push(self.fit()?);
                    break;
                }

                self.toward = what == Called::Func(Func::Limit) && args.len() == 1;
                self.labels = matches!(what, Called::Func(Func::Bars | Func::Pie))
                    && args.is_empty()
                    && matches!(self.peek().0, Token::Sign('['));
                let arg = self.test();
                self.toward = false;
                self.labels = false;
                args.push(arg?);

                // "x -> 0+": from above
                if what == Called::Func(Func::Limit)
                    && args.len() == 2
                    && let (Token::Sign(sign @ ('+' | '-')), _, end) = self.peek()
                    && matches!(token(self.chars, end).0, Token::Sign(')') | Token::End)
                {
                    self.at = end;
                    let side = if sign == '+' { "above" } else { "below" };
                    args.push(Node::Ref(Ref::Local(side.to_owned())));
                }

                match self.peek() {
                    (Token::Sign(','), _, end) => self.at = end,
                    _ => break,
                }
            }
        }

        self.own.truncate(outer);
        self.drawn = drawn;

        self.bars = bars;
        self.calls -= 1;

        // "sum(k, 1..3)": the letter of the range is missing
        if let (Token::Through, at, end) = self.peek()
            && matches!(
                what,
                Called::Sum | Called::Func(Func::Plot | Func::Plot3d | Func::Polar)
            )
        {
            return Err(unreadable(RANGE, at, end));
        }

        if what == Called::Sum
            && range.is_none()
            && args.len() > 1
            && let Some(Node::Span { .. }) = args.last()
        {
            return Err(unreadable(RANGE, open, self.at));
        }

        self.close(open)?;

        if what == Called::Func(Func::Plot) && !args.is_empty() {
            return plotted(args, ranges).map_err(|why| unreadable(why, start, self.at));
        }

        if what == Called::Func(Func::Plot3d) && !args.is_empty() {
            return raised(args, ranges).map_err(|why| unreadable(why, start, self.at));
        }

        if what == Called::Func(Func::Polar) && ranges.len() > 1 {
            return Err(unreadable(
                "polar has one range, that of its angle: θ = 0..2 pi",
                start,
                self.at,
            ));
        }

        if what == Called::Func(Func::Polar) && args.len() == 1 {
            let letter = ranges.first().map_or_else(
                || {
                    let read = |letter: &&&str| has_letter(&args[0], letter);
                    (*POLAR_LETTERS.iter().find(read).unwrap_or(&"θ")).to_owned()
                },
                |range| range.name.clone(),
            );
            let mut parts = vec![function(args.remove(0), &letter)];
            parts.extend(ranges.pop().map(span));
            return Ok(Node::Call(Func::Polar, parts));
        }

        // diff(Times) is a list's differences; diff(x^2; x) is the derivative it always was
        let what = match what {
            Called::Func(Func::Diff) if !self.differs(&args) => Called::Func(Func::Derive),
            what => what,
        };

        let func = match (what, range, args.pop()) {
            (_, Some(range), Some(body)) => {
                return Ok(Node::Sum {
                    body: Box::new(body),
                    range,
                });
            }
            (what, _, last) => {
                args.extend(last);

                match what {
                    Called::Func(func) => func,
                    Called::Sum => Func::Sum,
                    what => return self.aliased(what, start, args),
                }
            }
        };
        let (least, most) = FUNCS
            .iter()
            .find(|(_, own, _, _)| *own == func)
            .map_or((1, 1), |(_, _, least, most)| (*least, *most));

        if args.len() < least || args.len() > most {
            let takes = match (least, most) {
                (1, 1) => "1 value".to_owned(),
                (1, 2) => "1 or 2 values".to_owned(),
                (least, most) if least == most => format!("{least} values"),
                _ => format!("{least} value or more"),
            };
            return Err(unreadable(&format!("{name} takes {takes}"), start, self.at));
        }

        // bars([Red, Green], [3, 5]): the labels are words, whatever lines have these names
        if matches!(func, Func::Bars | Func::Pie)
            && let [Node::List { items, unit: None }, _] = args.as_mut_slice()
        {
            for item in items {
                if let Node::Ref(reference) = item
                    && let Ref::Name(parts) = reference
                {
                    *reference = Ref::Local(parts.join("."));
                }
            }
        }

        // int(x^2; x = 0..1) is an integral, int(2.7) the whole number under it
        let func = match args.as_slice() {
            [_, Node::Binary(Op::Cmp(Cmp::Eq), _, _)] if func == Func::Floor => Func::Integrate,
            _ => func,
        };

        if func.is_algebra() {
            about(&mut args);
        }

        let made = Node::Call(func, args);
        // linfit(Load, Stretch)(500 N): a fit is a function, called at once
        let gives = matches!(&made, Node::Call(func, args) if func.fits() || of_a_law(*func, args));
        if gives {
            self.applied(made, true)
        } else {
            Ok(made)
        }
    }

    // Whether what diff is given may be a list: one made there, or names that all have a line and are no function's. A
    // letter nobody has made is one to derive by
    fn differs(&self, args: &[Node]) -> bool {
        let [arg] = args else {
            return false;
        };
        let Some(typing) = self.typed else {
            return true;
        };

        match arg {
            Node::List { .. } | Node::Build { .. } | Node::Span { .. } => return true,
            Node::Call(func, _) if func.orders() || matches!(func, Func::Sample | Func::Values) => {
                return true;
            }
            Node::Ref(Ref::Name(parts)) if typing.names.is_function(parts, typing.here) => {
                return false;
            }
            Node::Call(func, _) if func.is_algebra() => return false,
            Node::Lambda { .. } | Node::Prime(..) => return false,
            _ => {}
        }

        let mut known = true;
        each_ref(&mut arg.clone(), &mut |reference| {
            if let Ref::Name(parts) = reference {
                // i, no line having that name, is a letter as any other: diff(i^2)
                known &= typing.names.knows(parts, typing.here)
                    && !typing.names.is_unit_i(parts, typing.here);
            }
        });
        known
    }

    // What a scatter is fitted with: "fit = linear", "fit = poly(3)"
    fn fit(&mut self) -> Result<Node, Fault> {
        let how = |start: usize, end: usize| unreadable(FIT, start, end);

        match (self.bump(), self.bump()) {
            ((Token::Word(word), _, _), (Token::Cmp(Cmp::Eq), _, _)) if word == "fit" => {}
            ((_, start, _), (_, _, end)) => return Err(how(start, end)),
        }

        let (Token::Word(mut word), start, mut end) = self.bump() else {
            return Err(how(self.at, self.at));
        };

        if word == "poly" {
            match (self.bump(), self.bump(), self.bump()) {
                (
                    (Token::Sign('('), _, _),
                    (Token::Number { value, .. }, _, _),
                    (Token::Sign(')'), _, last),
                ) => {
                    word = format!("poly({value})");
                    end = last;
                }
                _ => return Err(how(start, self.at)),
            }
        }

        if Fitted::named(&word).is_none() {
            return Err(how(start, end));
        }

        Ok(Node::Ref(Ref::Local(word)))
    }

    // The rest of a plot's part, or of the whole plot: each sign with how deep in brackets it is, up to its end
    fn ahead(&self) -> impl Iterator<Item = (Token, usize)> + '_ {
        let mut at = self.at;
        let mut depth = 0_usize;
        std::iter::from_fn(move || {
            let (token, _, end) = token(self.chars, at);

            match token {
                Token::End => return None,
                Token::Sign('(' | '[') => depth += 1,
                Token::Sign(')' | ']') => depth = depth.checked_sub(1)?,
                _ => {}
            }

            if end <= at {
                return None;
            }

            at = end;
            Some((token, depth))
        })
    }

    // The letters written after an algebra function's formula, or those it has when none is: "; x)", "; x = 0..1"
    fn letters_about(&self) -> Vec<String> {
        let mut found = Vec::new();
        let mut after = false;
        let mut before = Token::End;

        for (token, depth) in self.ahead() {
            if after
                && depth <= 1
                && matches!(before, Token::Sign(',' | ';' | '['))
                && let Token::Word(word) = &token
            {
                found.push(word.clone());
            }

            after |= depth == 0 && matches!(token, Token::Sign(',' | ';'));
            before = token;
        }

        if found.is_empty() {
            found = ["x", "y", "z", "t", "n", "k"].map(str::to_owned).to_vec();
        }

        found
    }

    // Whether ".." comes before the next part
    fn through_comes(&self) -> bool {
        self.ahead()
            .take_while(|(token, depth)| !(*depth == 0 && matches!(token, Token::Sign(',' | ';'))))
            .any(|(token, depth)| depth == 0 && matches!(token, Token::Through))
    }

    // Whether two values between brackets come, and nothing after them: "(cos(t), sin(t))"
    fn pair_comes(&self) -> bool {
        if !matches!(self.peek(), (Token::Sign('('), _, _)) || self.lambda_comes().is_some() {
            return false;
        }

        let mut parted = false;
        let mut closed = false;

        for (token, depth) in self.ahead() {
            if closed {
                return parted && matches!(token, Token::Sign(',' | ';'));
            }

            parted |= depth == 1 && matches!(token, Token::Sign(',' | ';'));
            closed = depth == 0;
        }

        parted
    }

    fn pair(&mut self) -> Result<Node, Fault> {
        let (_, open, after) = self.peek();
        self.at = after;
        self.bracket(open)?;
        let x = self.test()?;

        match self.bump() {
            (Token::Sign(','), _, _) => {}
            (_, start, end) => return Err(unreadable(PAIR, start, end)),
        }

        let y = self.test()?;

        if let (Token::Sign(','), start, end) = self.peek() {
            return Err(unreadable(PAIR, start, end));
        }

        self.close(open)?;
        Ok(Node::Call(Func::Pair, vec![x, y]))
    }

    // A surface placed by two letters: "(x(u, v), y(u, v), z(u, v))"
    fn triple(&mut self) -> Result<Node, Fault> {
        let (_, open, after) = self.peek();
        self.at = after;
        self.bracket(open)?;
        let mut parts = vec![self.test()?];

        while parts.len() < 3 {
            match self.bump() {
                (Token::Sign(','), _, _) => parts.push(self.test()?),
                (_, start, end) => return Err(unreadable(TRIPLE, start, end)),
            }
        }

        if let (Token::Sign(','), start, end) = self.peek() {
            return Err(unreadable(TRIPLE, start, end));
        }

        self.close(open)?;
        Ok(Node::Call(Func::Triple, parts))
    }

    // The letters of what is drawn, that are no units there: those of the ranges to come, and those they have when
    // no range says them
    fn letters_drawn(&self) -> Vec<String> {
        let mut letters: Vec<String> = ["x", "y", "θ"].map(str::to_owned).to_vec();
        let mut before: Option<String> = None;
        let mut named: Option<String> = None;

        for (token, depth) in self.ahead() {
            match token {
                Token::Cmp(Cmp::Eq) if depth == 0 => named = before.take(),
                Token::Through if depth == 0 => letters.extend(named.take()),
                Token::Sign(',' | ';') => named = None,
                _ => {}
            }

            before = match token {
                Token::Word(word) => Some(word),
                _ => None,
            };
        }

        if self.pair_comes() {
            letters.extend([PATH_LETTER, "u", "v"].map(str::to_owned));
        }

        letters
    }

    // Whether "k =" comes next, and so a range
    fn range_comes(&self) -> bool {
        let (Token::Word(_), _, end) = self.peek() else {
            return false;
        };

        matches!(token(self.chars, end).0, Token::Cmp(Cmp::Eq))
    }

    // A range: "k = 1..n"
    fn range(&mut self) -> Result<Range, Fault> {
        let how = |start: usize, end: usize| unreadable(RANGE, start, end);
        let name = match self.bump() {
            (Token::Word(word), _, _) if !is_keyword(&word) => word,
            (_, start, end) => return Err(how(start, end)),
        };

        match self.bump() {
            (Token::Cmp(Cmp::Eq), _, _) => {}
            (_, start, end) => return Err(how(start, end)),
        }

        let from = self.sum()?;

        match self.bump() {
            (Token::Through, _, _) => {}
            (_, start, end) => return Err(how(start, end)),
        }

        let to = self.sum()?;
        Ok(Range { name, from, to })
    }
}

// Whether a value of a list is a number written with its unit, or its percent sign
fn has_unit(item: &Node) -> bool {
    match item {
        Node::Number { unit, percent, .. } => unit.is_some() || *percent,
        Node::Neg(inner) => has_unit(inner),
        _ => false,
    }
}

// Whether a call gives a law's density or its shares as a function: pdf(normal(0, 1))
fn of_a_law(func: Func, args: &[Node]) -> bool {
    matches!(func, Func::Pdf | Func::Cdf) && args.len() == 1
}

// How a fit is asked of a scatter
const FIT: &str = "A fit is written fit = linear, poly(2) to poly(6), exp, log or power";

// What a pair that cannot be read says
const PAIR: &str = "A path is written with two functions of one letter: (cos(t), sin(t))";

// The same for a surface placed by two letters
const TRIPLE: &str = "A surface by two letters is written with three functions of them: ((2 + cos(v)) cos(u), (2 + cos(v)) sin(u), sin(v))";

// The letters of a plot whose ranges are left out, that of a path, and those a polar curve may turn by
const PLOT_LETTER: &str = "x";
const HEIGHT_LETTER: &str = "y";
const PATH_LETTER: &str = "t";
// The letters of a surface placed by two of them, when no range says them
const SURFACE_LETTERS: [&str; 2] = ["u", "v"];
const POLAR_LETTERS: [&str; 4] = ["θ", "theta", "t", "x"];

fn span(range: Range) -> Node {
    Node::Span {
        from: Box::new(range.from),
        to: Box::new(range.to),
        step: None,
    }
}

fn function(body: Node, letter: &str) -> Node {
    Node::Lambda {
        letters: vec![letter.to_owned()],
        body: Box::new(body),
    }
}

// Whether it is true or false, and so an equation or a region to draw
fn holds_or_not(node: &Node) -> bool {
    matches!(
        node,
        Node::Binary(Op::Cmp(_) | Op::And | Op::Or, _, _) | Node::Not(_)
    )
}

// A plot's parts as functions, plot(sin(x)) being plot(x -> sin(x)); one without its letter is a function's name. An
// equation is a function of both axes' letters, and a pair is two functions of its own letter, its range beside them.
// The axes' ranges come last, x's then y's
fn plotted(mut args: Vec<Node>, ranges: Vec<Range>) -> Result<Node, &'static str> {
    let is_pair = |arg: &Node| matches!(arg, Node::Call(Func::Pair, _));
    let own = |args: &[Node], range: &Range| {
        let read = |arg: &Node| has_letter(arg, &range.name);
        args.iter().any(|arg| is_pair(arg) && read(arg))
            && !args.iter().any(|arg| !is_pair(arg) && read(arg))
    };
    let (paths, axes): (Vec<Range>, Vec<Range>) =
        ranges.into_iter().partition(|range| own(&args, range));

    if axes.len() > 2 {
        return Err("A plot has a range for x and one for y: x = a..b, y = c..d");
    }

    let equations = args.iter().any(holds_or_not);
    let letter = axes
        .first()
        .map_or_else(|| PLOT_LETTER.to_owned(), |range| range.name.clone());
    let height = axes
        .get(1)
        .map_or_else(|| HEIGHT_LETTER.to_owned(), |range| range.name.clone());

    if letter == height || equations && axes.len() == 1 && letter == HEIGHT_LETTER {
        return Err("Write the range of x first: x = a..b, y = c..d");
    }

    if !equations && height != HEIGHT_LETTER {
        return Err("The second range is the height's: x = a..b, y = c..d");
    }

    for arg in &mut args {
        // "roots": what to mark on the curves, no name of the page
        if let Node::Ref(reference) = arg
            && let Ref::Name(parts) = reference
            && let [word] = parts.as_slice()
            && Marked::named(word).is_some()
        {
            *reference = Ref::Local(word.clone());
            continue;
        }

        if holds_or_not(arg) {
            let body = std::mem::replace(arg, Node::Ref(Ref::Local(letter.clone())));
            *arg = Node::Lambda {
                letters: vec![letter.clone(), height.clone()],
                body: Box::new(body),
            };
            continue;
        }

        if let Node::Call(Func::Pair, parts) = arg {
            let read = |name: &str| parts.iter().any(|part| has_letter(part, name));
            let range = paths
                .iter()
                .chain(&axes)
                .find(|range| read(&range.name))
                .cloned();
            let own = range
                .as_ref()
                .map_or_else(|| PATH_LETTER.to_owned(), |range| range.name.clone());
            *parts = std::mem::take(parts)
                .into_iter()
                .map(|part| function(part, &own))
                .chain(range.map(span))
                .collect();
            continue;
        }

        // points(xs, ys) reads lists, and pdf(law) is a function, whatever its letters
        if matches!(arg, Node::Call(func, args) if func.draws_lists() || of_a_law(*func, args)) {
            continue;
        }

        if !matches!(arg, Node::Lambda { .. }) && (!axes.is_empty() || has_letter(arg, &letter)) {
            let body = std::mem::replace(arg, Node::Ref(Ref::Local(letter.clone())));
            *arg = function(body, &letter);
        }
    }

    args.extend(axes.into_iter().map(span));
    Ok(Node::Call(Func::Plot, args))
}

// A plot3d's parts as functions: sin(x) cos(y) is (x, y) -> sin(x) cos(y), one without its letters a function's name. A
// surface placed by two letters is three functions of its own, their ranges beside them. The ranges of the floor come last
fn raised(mut args: Vec<Node>, ranges: Vec<Range>) -> Result<Node, &'static str> {
    let is_triple = |arg: &Node| matches!(arg, Node::Call(Func::Triple, _));
    let only_placed = args.iter().all(is_triple);
    let (own, floor): (Vec<Range>, Vec<Range>) = ranges.into_iter().partition(|range| {
        let read = |arg: &Node| has_letter(arg, &range.name);
        only_placed
            || args.iter().any(|arg| is_triple(arg) && read(arg))
                && !args.iter().any(|arg| !is_triple(arg) && read(arg))
    });

    if floor.len() == 1 || floor.len() > 2 {
        return Err("A surface has a range for each of its two letters: x = a..b, y = c..d");
    }

    let letters = match floor.as_slice() {
        [x, y] => vec![x.name.clone(), y.name.clone()],
        _ => vec![PLOT_LETTER.to_owned(), HEIGHT_LETTER.to_owned()],
    };

    if letters[0] == letters[1] {
        return Err("The two ranges of a surface have a letter each: x = a..b, y = c..d");
    }

    for arg in &mut args {
        if let Node::Call(Func::Triple, parts) = arg {
            let read = |name: &str| parts.iter().any(|part| has_letter(part, name));
            // Those it reads, then those no surface does: a letter may be in none of the three
            let mut mine: Vec<Range> = own
                .iter()
                .chain(&floor)
                .filter(|range| read(&range.name))
                .cloned()
                .collect();

            if mine.len() == 1 && own.len() == 2 {
                mine = own.clone();
            }

            let both: Vec<String> = match mine.as_slice() {
                [u, v] if u.name != v.name => vec![u.name.clone(), v.name.clone()],
                [] => SURFACE_LETTERS.map(str::to_owned).to_vec(),
                _ => {
                    return Err(
                        "A surface by two letters has a range for each: u = a..b, v = c..d",
                    );
                }
            };
            *parts = std::mem::take(parts)
                .into_iter()
                .map(|part| Node::Lambda {
                    letters: both.clone(),
                    body: Box::new(part),
                })
                .chain(mine.into_iter().map(span))
                .collect();
            continue;
        }

        // "z = x^2 + y^2" is its height
        if let Node::Binary(Op::Cmp(Cmp::Eq), left, right) = arg
            && matches!(&**left, Node::Ref(Ref::Name(parts)) if matches!(parts.as_slice(), [one] if one == "z"))
            && !has_letter(right, "z")
        {
            *arg = std::mem::replace(right, Node::Ref(Ref::Local(String::new())));
        }

        if holds_or_not(arg) {
            return Err(
                "plot3d draws a height over x and y: plot3d(sin(x) cos(y)), not an equation",
            );
        }

        // A name alone is a function's, unless ranges say which letters are the floor's
        if !matches!(arg, Node::Lambda { .. })
            && (!floor.is_empty()
                || !matches!(arg, Node::Ref(_))
                || letters.iter().any(|letter| has_letter(arg, letter)))
        {
            let body = std::mem::replace(arg, Node::Ref(Ref::Local(String::new())));
            *arg = Node::Lambda {
                letters: letters.clone(),
                body: Box::new(body),
            };
        }
    }

    args.extend(floor.into_iter().map(span));
    Ok(Node::Call(Func::Plot3d, args))
}

/// plot_parts
///
/// Args:    args: a plot's
/// Returns: what it draws, then its ranges: x's, then y's
pub(crate) fn plot_parts(args: &[Node]) -> (&[Node], &[Node]) {
    let count = args
        .iter()
        .rev()
        .take_while(|arg| matches!(arg, Node::Span { .. }))
        .count();
    args.split_at(args.len() - count)
}

/// height_of
///
/// Args:    part: one of a plot's
/// Returns: f(x) when it is the equation y = f(x), drawn as the function it is
pub(crate) fn height_of(part: &Node) -> Option<(&str, &Node)> {
    let Node::Lambda { letters, body } = part else {
        return None;
    };
    let ([x, y], Node::Binary(Op::Cmp(Cmp::Eq), left, right)) = (letters.as_slice(), &**body)
    else {
        return None;
    };
    let alone = |side: &Node| match side {
        Node::Ref(Ref::Local(one)) => one == y,
        Node::Ref(Ref::Name(parts)) => matches!(parts.as_slice(), [one] if one == y),
        _ => false,
    };

    if alone(left) && !has_letter(right, y) {
        Some((x, right))
    } else if alone(right) && !has_letter(left, y) {
        Some((x, left))
    } else {
        None
    }
}

// Whether a part reads a letter
fn has_letter(node: &Node, letter: &str) -> bool {
    let mut found = false;
    each_ref(&mut node.clone(), &mut |reference| {
        found |= match reference {
            Ref::Name(parts) => matches!(parts.as_slice(), [one] if one == letter),
            Ref::Local(one) => one == letter,
            _ => false,
        };
    });
    found
}

// A plot as it is typed: each curve's formula alone, its letter being the range's
fn write_plot(args: &[Node], out: &mut String, spelling: &Writing<'_, '_>) {
    let (curves, ranges) = plot_parts(args);
    let both = curves.iter().find_map(|curve| match curve {
        Node::Lambda { letters, .. } if letters.len() == 2 => Some(letters.as_slice()),
        _ => None,
    });
    let own = |curve: &Node| match curve {
        Node::Lambda { letters, .. } if letters.len() == 1 => Some(letters[0].clone()),
        _ => None,
    };
    let letter = both
        .map(|both| both[0].clone())
        .or_else(|| {
            ranges
                .first()
                .and_then(|_| curves.iter().rev().find_map(own))
        })
        .unwrap_or_else(|| PLOT_LETTER.to_owned());
    let height = both.map_or(HEIGHT_LETTER, |both| &both[1]);
    let mut said: Vec<(&str, &Node)> = ranges
        .iter()
        .zip([letter.as_str(), height])
        .map(|(range, letter)| (letter, range))
        .collect();
    out.push_str("plot(");

    for (at, curve) in curves.iter().enumerate() {
        if at > 0 {
            out.push_str(spelling.between());
        }

        match curve {
            Node::Lambda { letters, body } if letters.len() == 2 && holds_or_not(body) => {
                write(body, out, spelling);
            }
            Node::Lambda { letters, body }
                if letters.as_slice() == std::slice::from_ref(&letter)
                    && (!ranges.is_empty() || has_letter(body, &letter)) =>
            {
                write(body, out, spelling);
            }
            Node::Call(Func::Pair, parts) => {
                write(curve, out, spelling);

                if let [Node::Lambda { letters, .. }, _, range] = parts.as_slice()
                    && !said.iter().any(|(own, _)| *own == letters[0])
                {
                    said.push((&letters[0], range));
                }
            }
            curve => write(curve, out, spelling),
        }
    }

    for (letter, range) in said {
        write_ends(letter, range, out, spelling);
    }

    out.push(')');
}

// A plot3d as it is typed: each height's formula alone, its letters being those of the ranges
fn write_raised(args: &[Node], out: &mut String, spelling: &Writing<'_, '_>) {
    let (parts, floor) = plot_parts(args);
    let own = |part: &Node| match part {
        Node::Lambda { letters, .. } if letters.len() == 2 => Some(letters.clone()),
        _ => None,
    };
    let usual = || vec![PLOT_LETTER.to_owned(), HEIGHT_LETTER.to_owned()];
    let letters = if floor.is_empty() {
        usual()
    } else {
        parts.iter().rev().find_map(own).unwrap_or_else(usual)
    };
    let mut said: Vec<(&str, &Node)> = letters
        .iter()
        .map(String::as_str)
        .zip(floor.iter())
        .collect();
    out.push_str("plot3d(");

    for (at, part) in parts.iter().enumerate() {
        if at > 0 {
            out.push_str(spelling.between());
        }

        match part {
            Node::Lambda { letters: own, body }
                if *own == letters && (!floor.is_empty() || !matches!(**body, Node::Ref(_))) =>
            {
                write(body, out, spelling);
            }
            Node::Call(Func::Triple, own) => {
                write(part, out, spelling);

                if let [Node::Lambda { letters, .. }, _, _, ranges @ ..] = own.as_slice() {
                    for (letter, range) in letters.iter().zip(ranges) {
                        if !said.iter().any(|(own, _)| own == letter) {
                            said.push((letter, range));
                        }
                    }
                }
            }
            part => write(part, out, spelling),
        }
    }

    for (letter, range) in said {
        write_ends(letter, range, out, spelling);
    }

    out.push(')');
}

// A range after what is drawn: "; x = 0..10"
fn write_ends(letter: &str, range: &Node, out: &mut String, spelling: &Writing<'_, '_>) {
    if let Node::Span { from, to, .. } = range {
        out.push_str(spelling.between());
        let _ = write!(out, "{} = ", name_text(letter));
        write_in(from, tightness(from) < 5, out, spelling);
        out.push_str("..");
        write_in(to, tightness(to) < 5, out, spelling);
    }
}

// The formula of a function whose letter is said elsewhere
fn body_of(node: &Node) -> &Node {
    match node {
        Node::Lambda { body, .. } => body,
        node => node,
    }
}

// How tightly a part holds together, to know where brackets are needed
fn tightness(node: &Node) -> u8 {
    match node {
        Node::Lambda { .. } => 0,
        Node::Span { .. } => 4,
        Node::Binary(Op::Or, _, _) => 1,
        Node::Binary(Op::And, _, _) => 2,
        Node::Not(_) => 3,
        Node::Binary(Op::Cmp(_), _, _) => 4,
        Node::Binary(Op::Add | Op::Sub, _, _) => 5,
        Node::Binary(Op::Mul | Op::Div, _, _) => 6,
        Node::Neg(_) => 7,
        Node::Number { unit: Some(_), .. } | Node::Number { percent: true, .. } => 7,
        Node::Binary(Op::Pow, _, _) => 8,
        _ => 9,
    }
}

fn write_in(node: &Node, bracket: bool, out: &mut String, spelling: &Writing<'_, '_>) {
    if bracket {
        out.push('(');
        write(node, out, spelling);
        out.push(')');
    } else {
        write(node, out, spelling);
    }
}

/// The text of a number that reads back the same number.
pub fn number_text(value: f64) -> String {
    let size = value.abs();

    if size != 0.0 && !(1e-5..1e15).contains(&size) {
        format!("{value:e}")
    } else {
        format!("{value}")
    }
}

/// name_text
///
/// Args:    part: a part of a name
/// Returns: it as a formula writes it: bare when it reads back so, else between quotes
pub fn name_text(part: &str) -> String {
    let words: Vec<&str> = part.split(' ').collect();
    let bare = words.iter().enumerate().all(|(at, word)| {
        let mut chars = word.chars();
        let Some(first) = chars.next() else {
            return false;
        };

        (at > 0 && word.chars().all(|c| c.is_ascii_digit()))
            || ((first.is_alphabetic() || first == '_')
                && first != 'π'
                && chars.all(|c| c.is_alphabetic() || c.is_ascii_digit() || c == '_')
                && !is_keyword(word))
    });

    if bare {
        part.to_owned()
    } else {
        format!("'{}'", part.replace('\'', "''"))
    }
}

fn write(node: &Node, out: &mut String, spelling: &Writing<'_, '_>) {
    match node {
        Node::Number {
            value,
            unit,
            percent,
        } => {
            out.push_str(&number_text(*value));

            if let Some(unit) = unit {
                out.push(' ');
                out.push_str(&if spelling.as_is.typed {
                    unit.typed_text()
                } else {
                    unit.formula_text()
                });
            }

            if *percent {
                out.push_str(" %");
            }

            spelling.leaf(out);
        }
        Node::Ref(name) => {
            out.push_str(&match name {
                Ref::Name(parts) => {
                    let written: Vec<String> = parts.iter().map(|part| name_text(part)).collect();
                    written.join(".")
                }
                Ref::Id(id) => (spelling.as_is.line)(*id),
                Ref::Group(group) => (spelling.as_is.group)(*group),
                Ref::Local(name) => name_text(name),
                Ref::Const(constant) => constant.name().to_owned(),
            });
            spelling.leaf(out);
        }
        Node::Neg(inner) => {
            out.push('-');
            write_in(inner, tightness(inner) < 7, out, spelling);
        }
        Node::Not(inner) => {
            out.push_str("not ");
            write_in(inner, tightness(inner) < 3, out, spelling);
        }
        Node::Binary(Op::Pow, base, exponent) => {
            write_in(base, tightness(base) <= 8, out, spelling);
            out.push('^');
            write_in(exponent, tightness(exponent) < 7, out, spelling);
        }
        Node::Binary(op, left, right) => {
            let own = tightness(node);
            let (left_in, right_in) = match op {
                // x = 0..1, as an integral's bounds are
                Op::Cmp(Cmp::Eq) if matches!(**right, Node::Span { .. }) => {
                    (tightness(left) <= own, false)
                }
                Op::Cmp(_) => (tightness(left) <= own, tightness(right) <= own),
                _ => (tightness(left) < own, tightness(right) <= own),
            };
            let sign = match op {
                Op::Add => " + ",
                Op::Sub => " - ",
                Op::Mul => " * ",
                Op::Div => " / ",
                Op::And => " and ",
                Op::Or => " or ",
                Op::Cmp(Cmp::Lt) => " < ",
                Op::Cmp(Cmp::Le) => " <= ",
                Op::Cmp(Cmp::Gt) => " > ",
                Op::Cmp(Cmp::Ge) => " >= ",
                Op::Cmp(Cmp::Eq) => " = ",
                Op::Cmp(Cmp::Ne) => " != ",
                Op::Pow => "^",
            };

            write_in(left, left_in, out, spelling);
            out.push_str(sign);
            write_in(right, right_in, out, spelling);
        }
        Node::Call(Func::Fact, args) => {
            if let [inner] = args.as_slice() {
                write_in(inner, tightness(inner) < 9, out, spelling);
            }

            out.push('!');
        }
        Node::Call(Func::Plot, args) => write_plot(args, out, spelling),
        Node::Call(Func::Plot3d, args) => write_raised(args, out, spelling),
        Node::Call(func @ (Func::Pair | Func::Triple), args) => {
            let count = if *func == Func::Pair { 2 } else { 3 };
            out.push('(');

            for (at, part) in args.iter().take(count).enumerate() {
                if at > 0 {
                    out.push_str(spelling.between());
                }

                write(body_of(part), out, spelling);
            }

            out.push(')');
        }
        Node::Call(Func::Polar, args) => {
            out.push_str("polar(");
            write(body_of(&args[0]), out, spelling);

            if let [Node::Lambda { letters, .. }, range] = args.as_slice() {
                write_ends(&letters[0], range, out, spelling);
            }

            out.push(')');
        }
        Node::Call(func, args) => {
            out.push_str(func.name());
            out.push('(');

            for (at, arg) in args.iter().enumerate() {
                if at > 0 {
                    out.push_str(spelling.between());
                }

                match arg {
                    Node::Ref(Ref::Local(fit)) if *func == Func::Scatter => {
                        let _ = write!(out, "fit = {fit}");
                    }
                    arg => write(arg, out, spelling),
                }
            }

            out.push(')');
        }
        Node::Sum { body, range } => {
            out.push_str("sum(");
            write(body, out, spelling);
            out.push_str(spelling.between());
            write_range(range, out, spelling);
            out.push(')');
        }
        Node::List { items, unit } => {
            out.push('[');
            write_all(items, out, spelling);
            out.push(']');

            if let Some(unit) = unit {
                out.push(' ');
                out.push_str(&if spelling.as_is.typed {
                    unit.typed_text()
                } else {
                    unit.formula_text()
                });
            }
        }
        Node::Build { body, name, over } => {
            out.push('[');
            write(body, out, spelling);
            out.push_str(spelling.between());
            let _ = write!(out, "{} = ", name_text(name));
            write(over, out, spelling);
            out.push(']');
        }
        Node::Span { from, to, step } => {
            write_in(from, tightness(from) < 5, out, spelling);
            out.push_str("..");
            write_in(to, tightness(to) < 5, out, spelling);

            if let Some(step) = step {
                out.push_str(" step ");
                write_in(step, tightness(step) < 5, out, spelling);
            }
        }
        Node::Index(base, index) => {
            write_in(base, tightness(base) < 9, out, spelling);
            out.push('[');
            write(index, out, spelling);
            out.push(']');
        }
        Node::Lambda { letters, body } => {
            let written: Vec<String> = letters.iter().map(|letter| name_text(letter)).collect();

            if let [one] = written.as_slice() {
                out.push_str(one);
            } else {
                out.push('(');
                out.push_str(&written.join(spelling.between()));
                out.push(')');
            }

            out.push_str(" -> ");
            write(body, out, spelling);
        }
        Node::Apply(callee, args) => {
            write_in(callee, tightness(callee) < 9, out, spelling);
            out.push('(');
            write_all(args, out, spelling);
            out.push(')');
        }
        Node::Prime(inner, primes) => {
            write_in(inner, tightness(inner) < 9, out, spelling);
            // After a name between quotes, a "'" would be one more letter of it: 'gap-f'′(2)
            let sign = if out.ends_with('\'') { "′" } else { "'" };
            out.push_str(&sign.repeat(usize::from(*primes)));
        }
    }
}

// Values one after another, as a function's or a list's
fn write_all(nodes: &[Node], out: &mut String, spelling: &Writing<'_, '_>) {
    for (at, node) in nodes.iter().enumerate() {
        if at > 0 {
            out.push_str(spelling.between());
        }

        write(node, out, spelling);
    }
}

fn write_range(range: &Range, out: &mut String, spelling: &Writing<'_, '_>) {
    let _ = write!(out, "{} = ", name_text(&range.name));
    write_in(&range.from, tightness(&range.from) < 5, out, spelling);
    out.push_str("..");
    write_in(&range.to, tightness(&range.to) < 5, out, spelling);
}
