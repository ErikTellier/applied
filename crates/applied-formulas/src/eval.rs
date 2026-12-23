// A formula calculated (docs/specs/formulas.md, items 6 to 17): the operations with their units, the
// functions, the comparisons within a billionth, the ranges, and the errors in words. Every part
// calculated spends a step of a budget, so that no formula runs for long.
//
// Lists and functions (docs/specs/plots-and-algebra.md, items 2 to 5 and 16): an operation on a list goes
// item by item, each item calculated by the same rules as a number alone; a summary takes every value of
// its lists; a function is called with its own letters, never the page's lines of those names.

use std::sync::Arc;

use crate::algebra::{
    Answer, Reads, TAKE_ONE, answered, as_read, each_solution, endless_sum, exact_marks, given,
};
use crate::charts::{self, Fit, Fitted, Kind, Name, Piece};
use crate::complex::{self, Keeps, REAL};
use crate::exact::complex::C;
use crate::exact::tree::Ex;
use crate::fault::{Fault, MAX_STEPS};
use crate::hypothesis::{self, Tested};
use crate::laws::Law;
use crate::orders;
use crate::parse::{Cmp, Const, Formula, Func, Node, Op, Range, Ref, height_of, plot_parts};
use crate::plot::{self, Axis, Mark, Marked, Plot, Samples};
use crate::surface::{self, Surfaces};
use crate::traces;
use crate::unit::{Dims, Held, MAX_HALVES, PLAIN, Unit, natural};
use crate::value::{
    Chance, Function, List, MAX_LIST, MAX_WHOLE, Over, Quantity, Test, Value, equal, figures,
    snapped,
};

/// What isprime costs, in steps.
const PRIME_STEPS: u64 = 64;
/// The most times a function is derived: each one doubles what it costs.
const MAX_ORDER: u8 = 4;
/// The steps a plot may spend, apart from its formula's: it calculates its functions thousands of times, each a
/// few steps, and quickly. One in so many counts as its formula's.
const PLOT_STEPS: u64 = 3_000_000;
const PLOT_SHARE: u64 = 8;
/// The range of a plot that says none.
const PLOT_RANGE: (f64, f64) = (-10.0, 10.0);
/// The same for each letter of a surface that says none.
const SURFACE_RANGE: (f64, f64) = (-5.0, 5.0);
const TWO_LETTERS: &str = "plot3d draws a function of two letters: plot3d(sin(x) cos(y))";
const TOO_BROKEN: &str =
    "This surface breaks in too many places to be drawn: write shorter ranges, x = a..b, y = c..d";
/// How deep functions may call functions that call functions.
const MAX_DEPTH: usize = 64;

/// Lines
///
/// Usage:  what a formula reads: `value` a line's by its id, or why there is none; `unit` the one it is
///         shown in, when it was typed or chosen, which a number alone beside it takes.
pub struct Lines<'a> {
    pub value: &'a dyn Fn(i64) -> Result<Value, Fault>,
    pub unit: &'a dyn Fn(i64) -> Option<Held>,
    /// What a plot keeps of the view it had.
    pub view: plot::Kept,
    /// The line calculated: what chance draws for it follows from its id.
    pub own: i64,
}

/// evaluate
///
/// Args:    formula: settled, its lines by their ids; lines: what it reads; loose: whether it is calculated
///          without units; steps: the steps it may spend, less those it spent when it returns
/// Returns: its value
pub fn evaluate(
    formula: &Formula,
    lines: &Lines<'_>,
    loose: bool,
    steps: &mut u64,
) -> Result<Value, Fault> {
    let mut run = Run {
        lines,
        loose,
        steps,
        letters: Vec::new(),
        depth: 0,
        draws: 0,
        keeps: Keeps::Any,
    };

    match (&formula.over, &formula.root) {
        // The sum of a series without end, by its closed form
        (None, root @ Node::Sum { range, .. }) if is_endless(range) => run.endless(root),
        // An algebra function alone keeps its answer as it is; in another formula it is read as what it is worth
        (None, Node::Call(func, args)) if func.is_algebra() => run.algebra(*func, args),
        // A test of hypotheses alone keeps its sentence; in another formula it is read as its p-value
        (None, Node::Call(func, args)) if func.is_hypothesis() => run
            .hypothesis(*func, args)
            .map(|made| Value::Tested(Box::new(made))),
        (None, root) => run.node(root),
        (Some(range), root) => run.over(root, range),
    }
}

fn is_endless(range: &Range) -> bool {
    matches!(range.to, Node::Ref(Ref::Const(Const::Infinity)))
}

struct Run<'a, 'f> {
    lines: &'a Lines<'a>,
    /// Whether every value is a number of the SI's, its unit let go.
    loose: bool,
    steps: &'a mut u64,
    /// The letters around the part calculated, a range's or a function's, with their values.
    letters: Vec<(&'f str, Value)>,
    /// How many functions are being called, one in another.
    depth: usize,
    /// How many times chance was drawn: each has values of its own.
    draws: u64,
    /// Whether it must stay with real numbers.
    keeps: Keeps,
}

// What a plot3d draws: a height over the floor, or a place given by two letters over their ranges
enum Raised {
    Height(Function),
    Placed {
        functions: Vec<Function>,
        ends: [(Quantity, Quantity); 2],
    },
}

fn test(holds: bool) -> Value {
    Value::Test(Test { holds, over: None })
}

fn number(quantity: Quantity) -> Result<Value, Fault> {
    finite(quantity).map(Value::Number)
}

fn finite(quantity: Quantity) -> Result<Quantity, Fault> {
    if quantity.value.is_nan() {
        Err(Fault::Refused("This has no result".to_owned()))
    } else if quantity.value.is_infinite() {
        Err(Fault::TooLarge)
    } else {
        Ok(quantity)
    }
}

fn refused<T>(why: &str) -> Result<T, Fault> {
    Err(Fault::Refused(why.to_owned()))
}

// A value that is not one number, said in words
pub(crate) fn not_a_number(value: &Value) -> Fault {
    Fault::Refused(
        match value {
            Value::Test(_) => "True or false is not a number: a test cannot be calculated with",
            Value::List(_) => {
                "A list is not one number: take one of its values, as L[1], or a summary, as mean(L)"
            }
            Value::Function(_) => "A function is not a number: call it, as f(2)",
            Value::Plot(_) | Value::Surfaces(_) => "A plot is not a number",
            Value::Law(_) => "A law of chance is not a number: draw it with sample, or read it with pdf, cdf or inverse",
            Value::Exact(_) => "This is not one number",
            Value::Tested(_) => "A test of hypotheses is read by its p-value: pvalue(T)",
            Value::Pairs(_) => "Pairs are not one number: draw them with points, or read them with map(Z, (x, y) -> …)",
            Value::Complex(_) => REAL,
            Value::Number(_) => "",
        }
        .to_owned(),
    )
}

// The ids a fit's coefficients are read by in its formula, and its R²: no line has them
const FIT_ID: i64 = i64::MIN + 16;
const R2_ID: i64 = i64::MIN + 15;
// The same for the law a pdf or a cdf reads
const LAW_ID: i64 = i64::MIN + 14;
// What a law's shares and their inverse cost, in steps
const LAW_STEPS: u64 = 4;
const INVERSE_STEPS: u64 = 200;
// The most bars a law of whole numbers is drawn with: past them, a line through their tops
const MOST_BARS: f64 = 300.0;
const NO_FIT: &str = "R2 is a fit's: R2(linfit(xs, ys))";
// The same for what reads a test of hypotheses
const NO_TEST: &str =
    "This is read of a test of hypotheses: pvalue(ttest(a, b)), or of its line's name";

// Data
//
// Usage:  what a plot draws of lists, in the SI's numbers: its pieces; the unit of x and the ends of the range that
//         shows them, the same for y; the places named along x; what x and y are; and the fits, each with its piece's
//         place, its kind and its cloud, for the equation is written in the axes' units.
struct Data {
    pieces: Vec<Piece>,
    x: Option<(Quantity, (f64, f64))>,
    y: (Quantity, (f64, f64)),
    labels: Vec<(f64, Name)>,
    titles: (Option<Name>, Option<Name>),
    fits: Vec<(usize, Fitted, Vec<f64>, Vec<f64>)>,
}

impl Default for Data {
    fn default() -> Data {
        Data {
            pieces: Vec::new(),
            x: None,
            y: (Quantity::plain(0.0), (0.0, 1.0)),
            labels: Vec::new(),
            titles: (None, None),
            fits: Vec::new(),
        }
    }
}

// How many slanted lines fill a region, across its view
const HATCHES: usize = 44;
// The most parts they are cut in, fewer lines being drawn past it, and the most dashes of a border, about
const MOST_HATCHED: usize = 260;
const MOST_DASHES: usize = 220;
// The signs a plot's points may take, a block keeping 5 000 with its names and its title (applied-server's)
const MOST_SIGNS: usize = 4_600;

// Trace
//
// Usage:  a part of a plot that is no function of x, as it was written, and how its places are found.
struct Trace {
    source: Node,
    how: How,
}

enum How {
    Path(Path),
    Equation {
        letters: Arc<[String]>,
        holds: Holds,
    },
}

// A path: its two functions of one letter, or a polar curve's one, its letter's unit, and its first places
struct Path {
    across: Function,
    up: Function,
    polar: bool,
    from: Quantity,
    first: traces::Steps,
}

// The comparisons of an equation, each as its left side less its right one, and how they are joined
struct Holds {
    sides: Vec<(Function, Cmp)>,
    tree: Tree,
}

enum Tree {
    Side(usize),
    And(Box<Tree>, Box<Tree>),
    Or(Box<Tree>, Box<Tree>),
    Not(Box<Tree>),
}

impl Trace {
    // The letters of the two axes, for an equation
    fn letters(&self) -> Option<&Arc<[String]>> {
        match &self.how {
            How::Equation { letters, .. } => Some(letters),
            How::Path(_) => None,
        }
    }
}

impl Holds {
    fn is_region(&self) -> bool {
        self.sides.iter().all(|(_, cmp)| *cmp != Cmp::Eq)
    }
}

impl Tree {
    fn answer(&self, sides: &[bool]) -> bool {
        match self {
            Tree::Side(at) => sides[*at],
            Tree::And(a, b) => a.answer(sides) && b.answer(sides),
            Tree::Or(a, b) => a.answer(sides) || b.answer(sides),
            Tree::Not(inner) => !inner.answer(sides),
        }
    }
}

// The comparisons a formula is made of, its left side less its right one each
fn tree_of(node: &Node, sides: &mut Vec<(Node, Cmp)>) -> Result<Tree, Fault> {
    let mut both = |a: &Node, b: &Node| -> Result<(Box<Tree>, Box<Tree>), Fault> {
        Ok((Box::new(tree_of(a, sides)?), Box::new(tree_of(b, sides)?)))
    };

    match node {
        Node::Binary(Op::And, a, b) => both(a, b).map(|(a, b)| Tree::And(a, b)),
        Node::Binary(Op::Or, a, b) => both(a, b).map(|(a, b)| Tree::Or(a, b)),
        Node::Not(inner) => Ok(Tree::Not(Box::new(tree_of(inner, sides)?))),
        Node::Binary(Op::Cmp(cmp), a, b) if *cmp != Cmp::Ne => {
            sides.push((Node::Binary(Op::Sub, a.clone(), b.clone()), *cmp));
            Ok(Tree::Side(sides.len() - 1))
        }
        _ => refused("A plot draws where =, <, ≤, > or ≥ holds: plot(y < x^2)"),
    }
}

// The room of one more part, beside what the others ask for
fn add(room: &mut Option<Data>, own: Data) -> Result<(), Fault> {
    *room = Some(match room.take() {
        Some(room) => room.with(own)?,
        None => own,
    });
    Ok(())
}

// Whether a part of a plot is an equation or an inequality; y = f(x) is the function it says
fn is_equation(part: &Node) -> bool {
    matches!(part, Node::Lambda { letters, body } if letters.len() == 2
        && matches!(&**body, Node::Binary(Op::Cmp(_) | Op::And | Op::Or, _, _) | Node::Not(_)))
        && height_of(part).is_none()
}

// A view as long a step across as up, large enough for a block up to twice as wide as it is tall, or as tall as it is
// wide, to be filled; and the part asked for in it
fn widened(x: (f64, f64), y: (f64, f64)) -> (plot::View, [f64; 4]) {
    let (wide, tall) = (x.1 - x.0, y.1 - y.0);
    let around = |(low, high): (f64, f64), side: f64| {
        let middle = f64::midpoint(low, high);
        (middle - side / 2.0, middle + side / 2.0)
    };
    let (across, up) = (wide.max(2.0 * tall), tall.max(2.0 * wide));
    let share = |part: f64| [0.5 - part / 2.0, 0.5 + part / 2.0];
    let ([left, right], [bottom, top]) = (share(wide / across), share(tall / up));
    (
        plot::View {
            x: around(x, across),
            y: around(y, up),
        },
        [left, right, bottom, top],
    )
}

type Placed = (Vec<Piece>, Vec<(f64, Name)>, (Option<Name>, Option<Name>));

impl Data {
    // Two parts on the same axes, the second in the next colours
    fn with(mut self, other: Data) -> Result<Data, Fault> {
        let next = self
            .pieces
            .iter()
            .map(|piece| piece.color + 1)
            .max()
            .unwrap_or(0);
        let before = self.pieces.len();
        let wide = |a: (f64, f64), b: (f64, f64)| (a.0.min(b.0), a.1.max(b.1));
        same_unit(&self.y.0, &other.y.0, "drawn together")?;
        self.x = match (self.x, other.x) {
            (Some((unit, a)), Some((own, b))) => {
                same_unit(&unit, &own, "drawn together")?;
                Some((unit, wide(a, b)))
            }
            (a, b) => a.or(b),
        };
        self.y.1 = wide(self.y.1, other.y.1);
        self.pieces
            .extend(other.pieces.into_iter().map(|piece| Piece {
                color: piece.color + next,
                ..piece
            }));
        self.fits.extend(
            other
                .fits
                .into_iter()
                .map(|(at, kind, xs, ys)| (at + before, kind, xs, ys)),
        );
        // Two lists on one axis: neither names it
        if self.titles.0 != other.titles.0 {
            self.titles.0 = None;
        }

        if self.titles.1 != other.titles.1 {
            self.titles.1 = None;
        }

        Ok(self)
    }

    // Bars named by their axis bear no name when they are alone; beside anything else they do, and their axis has none
    fn named_once(&mut self, alone: bool) {
        let title = self.titles.1.as_ref();

        if !self
            .pieces
            .iter()
            .any(|piece| piece.name.is_some() && piece.name.as_ref() == title)
        {
            return;
        }

        if alone && self.pieces.len() == 1 {
            self.pieces[0].name = None;
        } else {
            self.titles.1 = None;
        }
    }

    // The points that its boxes and the names of its places take, whatever is left
    fn fixed(&self) -> usize {
        let boxes = self
            .pieces
            .iter()
            .filter(|piece| matches!(piece.kind, Kind::Boxes | Kind::Hatch));
        let corners: usize = boxes.flat_map(|piece| &piece.stretches).map(Vec::len).sum();
        corners + self.labels.len() * 16
    }

    // How many of its pieces have points that can be fewer
    fn sharing(&self) -> usize {
        let lines = |piece: &&Piece| matches!(piece.kind, Kind::Line | Kind::Dots);
        self.pieces.iter().filter(lines).count()
    }

    // As the view shows it, its colours after those of the curves
    fn placed(
        mut self,
        x: &Axis,
        y: &Axis,
        across: (f64, f64),
        up: (f64, f64),
        curves: usize,
        most: usize,
    ) -> Placed {
        let turned = |values: &[f64], axis: &Axis, (low, high): (f64, f64)| -> Vec<f64> {
            values
                .iter()
                .map(|one| axis.from + (one - low) / (high - low) * (axis.to - axis.from))
                .collect()
        };

        for (at, kind, xs, ys) in &self.fits {
            self.pieces[*at].name = Fit::of(*kind, &turned(xs, x, across), &turned(ys, y, up))
                .ok()
                .map(|fit| Name::Words(fit.words()));
        }

        let mut pieces = Vec::with_capacity(self.pieces.len());

        for piece in &self.pieces {
            let mut placed = piece.placed(across, up, most);

            if placed.color != charts::INK {
                placed.color = placed.color.saturating_add(curves as u8);
            }

            pieces.push(placed);
        }

        (pieces, self.labels, self.titles)
    }
}

// What a list or a value is called beside others: its line, or its formula; None for one written out
fn called(part: &Node) -> Option<Name> {
    match part {
        Node::Number { .. } | Node::List { .. } | Node::Span { .. } => None,
        Node::Neg(inner) if matches!(**inner, Node::Number { .. }) => None,
        part => Some(Name::Source(part.clone())),
    }
}

// The most bars whose names are kept
const MOST_NAMED: usize = 50;

// Whether it is the density of a law of whole numbers, drawn as bars
fn is_counted((func, chance): &(Func, Chance)) -> bool {
    *func == Func::Pdf && chance.law.counts()
}

// A law of whole numbers as bars, each as tall as its number is likely
fn counted(chance: &Chance, part: &Node) -> Data {
    let ends = chance.law.ends();
    let numbers = (ends.0.ceil() as i64..=ends.1.floor() as i64).map(|x| x as f64);
    let mut piece = if ends.1 - ends.0 > MOST_BARS {
        let tops = numbers.map(|x| (x, chance.law.density(x))).collect();
        Piece::new(Kind::Line, vec![tops])
    } else {
        let boxes = numbers
            .flat_map(|x| [(x - 0.4, 0.0), (x + 0.4, chance.law.density(x))])
            .collect();
        Piece::new(Kind::Boxes, vec![boxes])
    };
    let most = piece.ends().map_or(1.0, |(_, y)| y.1);
    // Beside others it bears its name; alone, its axis does (named_once)
    piece.name = Some(Name::Source(part.clone()));
    Data {
        pieces: vec![piece],
        x: Some((Quantity::plain(1.0), charts::room(ends, 0.1, 0.0))),
        y: (Quantity::plain(0.0), charts::room((0.0, most), 0.12, 0.08)),
        titles: (None, Some(Name::Source(part.clone()))),
        ..Data::default()
    }
}

// Too few values make a shape that says nothing (item 42)
fn enough(count: usize, what: &str) -> Result<(), Fault> {
    if count < charts::LEAST_VALUES {
        return Err(Fault::Refused(format!(
            "{what} needs {} values or more",
            charts::LEAST_VALUES
        )));
    }

    Ok(())
}

// Each value's rank from 1, those that are equal sharing the middle of theirs
fn ranks(values: &[f64]) -> Vec<f64> {
    let mut order: Vec<usize> = (0..values.len()).collect();
    order.sort_by(|a, b| values[*a].total_cmp(&values[*b]));
    let mut ranks = vec![0.0; values.len()];
    let mut from = 0;

    while from < order.len() {
        let mut to = from;

        while to + 1 < order.len() && values[order[to + 1]] == values[order[from]] {
            to += 1;
        }

        for at in &order[from..=to] {
            ranks[*at] = (from + to) as f64 / 2.0 + 1.0;
        }

        from = to + 1;
    }

    ranks
}

fn as_number(value: Value) -> Result<Quantity, Fault> {
    match value {
        Value::Number(quantity) => Ok(quantity),
        other => Err(not_a_number(&other)),
    }
}

fn as_test(value: Value) -> Result<bool, Fault> {
    match value {
        Value::Test(test) => Ok(test.holds),
        Value::Number(_) => refused("A number is not true or false: compare it, with < or ="),
        Value::List(_) => refused("A list is not true or false: take one of its values, as L[1]"),
        Value::Function(_) => refused("A function is not true or false: call it, as f(2)"),
        Value::Plot(_) | Value::Surfaces(_) => refused("A plot is not true or false"),
        Value::Law(_) => refused("A law of chance is not true or false"),
        Value::Exact(_) => refused("An answer of the algebra is not true or false"),
        Value::Tested(_) => refused("A test of hypotheses is a p-value: compare it, as T < 0.05"),
        Value::Pairs(_) => refused("Pairs are not true or false"),
        Value::Complex(_) => refused("A number is not true or false: compare it, with ="),
    }
}

// The line a part reads alone, to name it in an error
fn line_of(node: &Node) -> Option<i64> {
    match node {
        Node::Ref(Ref::Id(id)) => Some(*id),
        _ => None,
    }
}

// A unit that is a difference: 5 K apart, never 5 °C
fn apart(quantity: Quantity) -> Quantity {
    Quantity {
        hint: quantity.hint.filter(|hint| !hint.has_offset()),
        ..quantity
    }
}

// The exponents of a product (sign 1) or a quotient (sign -1)
fn dims_of(left: &Dims, right: &Dims, sign: i32) -> Result<Dims, Fault> {
    let mut dims = PLAIN;

    for (at, own) in dims.iter_mut().enumerate() {
        let sum = i32::from(left[at]) + sign * i32::from(right[at]);

        if sum.abs() > MAX_HALVES {
            return Err(Fault::TooLarge);
        }

        *own = i8::try_from(sum).map_err(|_| Fault::TooLarge)?;
    }

    Ok(dims)
}

// Whether a number alone takes the unit of what it meets, or has none to lose
fn bare(quantity: &Quantity) -> bool {
    quantity.is_bare()
}

// A result worked out of a quantity whose unit could be followed, or not
fn worth(value: f64, followed: bool) -> Quantity {
    if followed {
        Quantity::plain(value)
    } else {
        Quantity::loose(value)
    }
}

/// Made
///
/// Usage:  a list being made one value at a time: numbers in one unit, or tests.
struct Made {
    values: Vec<f64>,
    first: Option<Value>,
}

impl Made {
    fn new(capacity: usize) -> Made {
        Made {
            values: Vec::with_capacity(capacity.min(MAX_LIST)),
            first: None,
        }
    }

    fn push(&mut self, value: Value) -> Result<(), Fault> {
        if self.values.len() >= MAX_LIST {
            return refused("A list has 100 000 values at most");
        }

        match (&self.first, &value) {
            (
                _,
                Value::List(_)
                | Value::Function(_)
                | Value::Plot(_)
                | Value::Surfaces(_)
                | Value::Law(_)
                | Value::Pairs(_),
            ) => {
                return refused("A list holds numbers or tests, not lists nor functions");
            }
            (_, Value::Complex(_)) => {
                return refused("A list holds real numbers, and one of these is complex");
            }
            (None, _) => self.first = Some(value.clone()),
            (Some(Value::Number(first)), Value::Number(own)) => {
                if first.dims != own.dims && !first.loose && !own.loose {
                    return Err(Fault::Units {
                        left: first.unit_words(),
                        right: own.unit_words(),
                        verb: "put in one list",
                    });
                }
            }
            (Some(Value::Test(_)), Value::Test(_)) => {}
            _ => return refused("A list holds numbers or tests, not both"),
        }

        self.values.push(match value {
            Value::Number(quantity) => quantity.value,
            Value::Test(test) => f64::from(u8::from(test.holds)),
            _ => 0.0,
        });
        Ok(())
    }

    fn done(self) -> Value {
        Value::List(match self.first {
            Some(Value::Number(first)) => List {
                values: self.values.into(),
                dims: first.dims,
                hint: first.hint,
                loose: first.loose,
                tests: false,
            },
            Some(Value::Test(_)) => List {
                tests: true,
                ..List::plain(self.values)
            },
            _ => List::plain(self.values),
        })
    }
}

// A list of quantities in one unit, its unit that of the first that says one
fn list_of(all: &[Quantity]) -> List {
    let leads = all
        .iter()
        .find(|one| one.hint.is_some())
        .or_else(|| all.iter().find(|one| !one.is_plain()))
        .or(all.first());

    List {
        values: all.iter().map(|one| one.value).collect(),
        dims: leads.map_or(PLAIN, |leads| leads.dims),
        hint: leads.and_then(|leads| leads.hint.clone()),
        loose: all.iter().any(|one| one.loose),
        tests: false,
    }
}

// A list that holds numbers, never tests
fn numbers(list: List) -> Result<List, Fault> {
    if list.tests {
        Err(not_a_number(&test(true)))
    } else {
        Ok(list)
    }
}

// The value at a place of sorted values, between two when it falls between: Excel's QUANTILE.INC
fn quantile(sorted: &[f64], p: f64) -> f64 {
    let at = (sorted.len() - 1) as f64 * p;
    let below = at.floor() as usize;
    let above = (below + 1).min(sorted.len() - 1);
    sorted[below] + (sorted[above] - sorted[below]) * (at - below as f64)
}

impl<'f> Run<'_, 'f> {
    fn step(&mut self, cost: u64) -> Result<(), Fault> {
        if *self.steps < cost {
            *self.steps = 0;
            return Err(Fault::TooLong);
        }

        *self.steps -= cost;
        Ok(())
    }

    fn node(&mut self, node: &'f Node) -> Result<Value, Fault> {
        self.step(1)?;

        match node {
            Node::Number {
                value,
                unit,
                percent,
            } => {
                let value = if *percent { value / 100.0 } else { *value };

                let quantity = match unit {
                    Some(unit) => Quantity::of(value, unit),
                    None => Quantity::plain(value),
                };
                Ok(Value::Number(self.let_go(quantity)))
            }
            Node::Ref(reference) => self.reference(reference),
            Node::Neg(inner) => {
                let value = self.node(inner)?;
                self.each(value, &mut |_, value| {
                    if let Value::Complex(own) = &value {
                        return complex::value(C(-own.value.0, -own.value.1));
                    }

                    let mut quantity = as_number(value)?;
                    quantity.value = -quantity.value;

                    // Minus 20 °C is no temperature: it is a difference, in kelvins
                    if quantity.hint.as_ref().is_some_and(|hint| hint.has_offset()) {
                        quantity.hint = None;
                    }

                    Ok(Value::Number(quantity))
                })
            }
            Node::Not(inner) => {
                let value = self.node(inner)?;
                self.each(value, &mut |_, value| Ok(test(!as_test(value)?)))
            }
            Node::Binary(op, left, right) => self.binary(*op, left, right),
            Node::Call(func, args) => self.call(*func, args, node),
            Node::Sum { range, .. } if is_endless(range) => match self.endless(node)? {
                Value::Number(own) => Ok(Value::Number(Quantity { known: None, ..own })),
                value => Ok(value),
            },
            Node::Sum { body, range } => self.sum(body, range),
            Node::List { items, unit } => self.list(items, unit.as_ref()),
            Node::Build { body, name, over } => self.build(body, name, over),
            Node::Span { from, to, step } => self.span(from, to, step.as_deref()),
            Node::Index(base, index) => self.index(base, index),
            Node::Lambda { letters, body } => self.lambda(letters, body),
            Node::Apply(callee, args) => self.apply(callee, args),
            Node::Prime(inner, primes) => match self.node(inner)? {
                Value::Function(mut function) => {
                    function.order = function.order.saturating_add(*primes);

                    if function.order > MAX_ORDER {
                        return refused("A function is derived 4 times at most: f''''");
                    }

                    if function.letters.len() != 1 {
                        return refused("Only a function of one letter is derived by a prime: f'");
                    }

                    Ok(Value::Function(function))
                }
                _ => refused("Only a function has a derivative: write f(x) = … first, then f'"),
            },
        }
    }

    // A value calculated item by item when it is a list, as it is when it is one value
    fn each(
        &mut self,
        value: Value,
        one: &mut dyn FnMut(&mut Self, Value) -> Result<Value, Fault>,
    ) -> Result<Value, Fault> {
        let Value::List(list) = value else {
            return one(self, value);
        };
        let mut made = Made::new(list.len());

        for at in 0..list.len() {
            self.step(1)?;
            let item = one(self, list.item(at))?;
            made.push(item)?;
        }

        Ok(made.done())
    }

    // Two values calculated item by item when one is a list; two lists must have as many values
    fn each_two(
        &mut self,
        (a, left): (Value, &Node),
        (b, right): (Value, &Node),
        one: &mut dyn FnMut(&mut Self, Value, Value) -> Result<Value, Fault>,
    ) -> Result<Value, Fault> {
        let count = match (&a, &b) {
            (Value::List(a), Value::List(b)) if a.len() != b.len() => {
                return Err(Fault::Lengths {
                    left: (line_of(left), a.len()),
                    right: (line_of(right), b.len()),
                });
            }
            (Value::List(list), _) | (_, Value::List(list)) => list.len(),
            _ => return one(self, a, b),
        };
        let item = |value: &Value, at: usize| match value {
            Value::List(list) => list.item(at),
            value => value.clone(),
        };
        let mut made = Made::new(count);

        for at in 0..count {
            self.step(1)?;
            let value = one(self, item(&a, at), item(&b, at))?;
            made.push(value)?;
        }

        Ok(made.done())
    }

    // A quantity without its unit, in a formula calculated so
    fn let_go(&self, quantity: Quantity) -> Quantity {
        if self.loose && !quantity.is_bare() {
            Quantity::loose(quantity.value)
        } else {
            quantity
        }
    }

    // The unit a number alone takes from what it meets: the one that is shown in, never the prefix its
    // value would be best read with, which changes as the value does
    fn unit_beside(&self, node: &Node, quantity: &Quantity) -> Held {
        let chosen = match node {
            Node::Ref(Ref::Id(id)) => {
                (self.lines.unit)(*id).filter(|unit| unit.dims == quantity.dims)
            }
            _ => None,
        };

        chosen
            .or_else(|| quantity.hint.clone())
            .unwrap_or_else(|| natural(&quantity.dims, 1.0).into())
    }

    // together
    //
    // Args:    values: each with the part it comes from; verb: what is done to them; apart: whether a
    //          difference is meant, so that 5 beside 20 °C is five degrees more
    // Returns: them in one unit: a number alone takes that of the others, and all let theirs go when one
    //          could not be followed; an error only for two units that were both given
    fn together(
        &self,
        mut values: Vec<(Quantity, &Node)>,
        verb: &'static str,
        apart: bool,
    ) -> Result<Vec<Quantity>, Fault> {
        if values.iter().any(|(value, _)| value.loose) {
            return Ok(values
                .into_iter()
                .map(|(value, _)| Quantity::loose(value.value))
                .collect());
        }

        let leads = values
            .iter()
            .find(|(value, _)| !value.is_plain())
            .map(|(value, node)| self.unit_beside(node, value));

        if let Some(unit) = leads {
            for (value, _) in &mut values {
                if bare(value) && !value.is_nothing() {
                    let mut taken = Quantity::of(value.value, &unit);

                    if apart {
                        taken.value = value.value * unit.factor;
                    }

                    *value = taken;
                }
            }
        }

        let mut first: Option<&Quantity> = None;

        for (value, _) in &values {
            match first {
                Some(first) => same_unit(first, value, verb)?,
                None if !value.is_nothing() => first = Some(value),
                None => {}
            }
        }

        Ok(values.into_iter().map(|(value, _)| value).collect())
    }

    // Two values in one unit
    fn pair(
        &self,
        a: (Quantity, &Node),
        b: (Quantity, &Node),
        verb: &'static str,
        apart: bool,
    ) -> Result<(Quantity, Quantity), Fault> {
        // What nearly every formula does costs no list
        if a.0.dims == b.0.dims && a.0.loose == b.0.loose {
            return Ok((a.0, b.0));
        }

        let mut both = self.together(vec![a, b], verb, apart)?.into_iter();

        match (both.next(), both.next()) {
            (Some(a), Some(b)) => Ok((a, b)),
            _ => Err(Fault::Refused("There is nothing to calculate".to_owned())),
        }
    }

    fn number(&mut self, node: &'f Node) -> Result<Quantity, Fault> {
        as_number(self.node(node)?)
    }

    fn test(&mut self, node: &'f Node) -> Result<bool, Fault> {
        as_test(self.node(node)?)
    }

    fn reference(&mut self, reference: &Ref) -> Result<Value, Fault> {
        match reference {
            Ref::Id(id) => Ok(match (self.lines.value)(*id)? {
                Value::Number(quantity) => Value::Number(self.let_go(Quantity {
                    known: None,
                    ..quantity
                })),
                Value::Exact(answer) => return self.answer_read(&answer),
                Value::Tested(tested) => Value::Number(Quantity::plain(tested.p)),
                Value::Complex(own) if self.keeps == Keeps::Real && !own.meant => {
                    return refused(REAL);
                }
                Value::Complex(own) => return complex::value(own.value),
                Value::List(list) if self.loose && !list.tests && list.dims != PLAIN => {
                    Value::List(List {
                        dims: PLAIN,
                        hint: None,
                        loose: true,
                        ..list
                    })
                }
                value => value,
            }),
            Ref::Group(_) => Err(Fault::Refused(
                "Several values at once go in a function, as sum( or max(".to_owned(),
            )),
            Ref::Local(name) => self
                .letters
                .iter()
                .rev()
                .find(|(letter, _)| letter == name)
                .map(|(_, value)| value.clone())
                .ok_or_else(|| Fault::NotAName {
                    name: name.clone(),
                    near: None,
                }),
            Ref::Const(Const::Pi) => Ok(Value::Number(Quantity::plain(std::f64::consts::PI))),
            Ref::Const(Const::E) => Ok(Value::Number(Quantity::plain(std::f64::consts::E))),
            Ref::Const(Const::G) => Ok(Value::Number(self.let_go(Quantity {
                value: 9.806_65,
                dims: [2, 0, -4, 0, 0, 0, 0, 0, 0, 0],
                hint: None,
                loose: false,
                known: None,
            }))),
            Ref::Const(Const::Infinity) => {
                refused("∞ is only the end of a range, or where a limit goes")
            }
            Ref::Const(Const::I) => complex::value(C(0.0, 1.0)),
            Ref::Name(parts) => Err(Fault::NotAName {
                name: parts.join("."),
                near: None,
            }),
        }
    }

    fn binary(&mut self, op: Op, left: &'f Node, right: &'f Node) -> Result<Value, Fault> {
        let a = self.node(left)?;

        // "x > 0 and 1/x < 2": what is already settled leaves the other side alone
        if let Value::Test(Test { holds, .. }) = a
            && ((op == Op::And && !holds) || (op == Op::Or && holds))
        {
            return Ok(test(holds));
        }

        let b = self.node(right)?;

        if !matches!(a, Value::List(_)) && !matches!(b, Value::List(_)) {
            return self.scalar(op, a, b, left, right);
        }

        self.each_two((a, left), (b, right), &mut |run, a, b| {
            run.scalar(op, a, b, left, right)
        })
    }

    // An operation on two values that are not lists
    fn scalar(
        &mut self,
        op: Op,
        a: Value,
        b: Value,
        left: &Node,
        right: &Node,
    ) -> Result<Value, Fault> {
        if let Some(made) = complex::two(op, &a, &b, self.keeps) {
            return made;
        }

        match op {
            Op::And => Ok(test(as_test(a)? && as_test(b)?)),
            Op::Or => Ok(test(as_test(a)? || as_test(b)?)),
            Op::Cmp(cmp) => self.compare(cmp, a, b, left, right),
            Op::Add | Op::Sub => {
                let (a, b) = (as_number(a)?, as_number(b)?);
                let verb = if op == Op::Add { "added" } else { "subtracted" };

                // Nothing added to 5 V is 5 V
                if b.is_nothing() {
                    return number(a);
                }

                if a.is_nothing() {
                    return number(Quantity {
                        value: if op == Op::Add { b.value } else { -b.value },
                        ..b
                    });
                }

                let (a, b) = self.pair((a, left), (b, right), verb, true)?;
                let value = if op == Op::Add {
                    a.value + b.value
                } else {
                    a.value - b.value
                };

                number(Quantity {
                    value,
                    hint: a.hint.or(b.hint),
                    ..b
                })
            }
            Op::Mul | Op::Div => times(as_number(a)?, as_number(b)?, op).map(Value::Number),
            Op::Pow => power(as_number(a)?, as_number(b)?),
        }
    }

    fn compare(
        &mut self,
        cmp: Cmp,
        a: Value,
        b: Value,
        left: &Node,
        right: &Node,
    ) -> Result<Value, Fault> {
        match (a, b) {
            (Value::Number(a), Value::Number(b)) => {
                let (a, b) = self.pair((a, left), (b, right), "compared", false)?;
                let same = equal(&a, &b);

                Ok(test(match cmp {
                    Cmp::Lt => a.value < b.value && !same,
                    Cmp::Le => a.value < b.value || same,
                    Cmp::Gt => a.value > b.value && !same,
                    Cmp::Ge => a.value > b.value || same,
                    Cmp::Eq => same,
                    Cmp::Ne => !same,
                }))
            }
            (Value::Test(a), Value::Test(b)) if matches!(cmp, Cmp::Eq | Cmp::Ne) => {
                Ok(test((a.holds == b.holds) == (cmp == Cmp::Eq)))
            }
            (Value::Test(_), Value::Test(_)) => Err(Fault::Refused(
                "Two tests are equal or not, never larger".to_owned(),
            )),
            (Value::Test(_), Value::Number(_)) | (Value::Number(_), Value::Test(_)) => Err(
                Fault::Refused("A test and a number cannot be compared".to_owned()),
            ),
            (Value::Number(_) | Value::Test(_), other) | (other, _) => Err(not_a_number(&other)),
        }
    }

    // What the lines a part reads are worth
    fn reads_of(&self, parts: &[Node]) -> Result<Reads, Fault> {
        let mut reads = Reads::new();

        for id in parts
            .iter()
            .flat_map(|part| Formula::from(part.clone()).reads())
        {
            let value = match (self.lines.value)(id)? {
                Value::Tested(tested) => Value::Number(Quantity::plain(tested.p)),
                value => value,
            };
            reads.insert(id, value);
        }

        Ok(reads)
    }

    // The letters around it that have a number, for the algebra
    fn letters_given(&self) -> Vec<(String, Ex)> {
        self.letters
            .iter()
            .filter_map(|(name, value)| Some(((*name).to_owned(), given(value)?)))
            .collect()
    }

    // A function of the algebra, its answer as it is (algebra.rs)
    fn algebra(&mut self, func: Func, args: &[Node]) -> Result<Value, Fault> {
        let reads = self.reads_of(args)?;
        answered(func, args, &reads, self.letters_given(), self.steps)
    }

    // An answer as a formula reads it: x^2 is a function, 2√2 a number, several solutions a list
    fn answer_read(&mut self, answer: &Answer) -> Result<Value, Fault> {
        match as_read(answer, self.lines.value)? {
            Value::Function(function) if function.letters.is_empty() => evaluate(
                &Formula::from((*function.body).clone()),
                self.lines,
                self.loose,
                self.steps,
            ),
            Value::Complex(_) if self.keeps == Keeps::Real => refused(REAL),
            value => Ok(value),
        }
    }

    // A function of the engine called; node: the whole call
    fn call(&mut self, func: Func, args: &'f [Node], node: &'f Node) -> Result<Value, Fault> {
        match func {
            Func::Plot | Func::Plot3d => return self.plot(func, args),
            Func::Triple => {
                return refused("Three functions are drawn by plot3d: plot3d((u, v, u v))");
            }
            _ if func.is_algebra() => {
                return match self.algebra(func, args)? {
                    Value::Exact(answer) => self.answer_read(&answer),
                    Value::Number(own) => Ok(Value::Number(Quantity { known: None, ..own })),
                    Value::Complex(_) if self.keeps == Keeps::Real => refused(REAL),
                    Value::Complex(own) => complex::value(own.value),
                    value => Ok(value),
                };
            }
            _ if func.draws_lists() => return self.plot(Func::Plot, std::slice::from_ref(node)),
            _ if func.fits() => return self.fitted(func, args),
            _ if func.is_law() => return self.law(func, args),
            Func::Pdf | Func::Cdf | Func::Inverse => return self.of_law(func, args),
            Func::Sample => return self.sample(args),
            _ if func.is_hypothesis() => {
                let made = self.hypothesis(func, args)?;
                return number(Quantity::plain(made.p));
            }
            Func::PValue | Func::Statistic => {
                let made = self.tested(&args[0])?;
                return number(Quantity::plain(if func == Func::PValue {
                    made.p
                } else {
                    made.statistic
                }));
            }
            Func::Diff => return self.differences(&args[0]),
            _ if func.orders() => return self.ordered(func, args),
            Func::R2 => {
                return match self.node(&args[0])? {
                    Value::Function(function) => function
                        .reads
                        .iter()
                        .find(|(id, _)| *id == R2_ID)
                        .map(|(_, r2)| r2.clone())
                        .ok_or_else(|| Fault::Refused(NO_FIT.to_owned())),
                    _ => refused(NO_FIT),
                };
            }
            Func::Corr | Func::Cov | Func::Spearman => return self.two_lists(func, args),
            Func::If => {
                return if self.test(&args[0])? {
                    self.node(&args[1])
                } else {
                    self.node(&args[2])
                };
            }
            Func::IsPrime => {
                let value = self.node(&args[0])?;
                return self.each(value, &mut |run, value| {
                    run.step(PRIME_STEPS)?;
                    let value = snapped(as_number(value)?.value);

                    if value.fract() != 0.0 || !(0.0..=MAX_WHOLE).contains(&value) {
                        return refused("isprime takes a whole number from 0 to 2^53");
                    }

                    Ok(test(is_prime(value as u64)))
                });
            }
            Func::Min | Func::Max => {
                let gathered = self.gather(args)?;
                let mut values = self.together(gathered, "compared", false)?.into_iter();
                let Some(mut best) = values.next() else {
                    return refused("There is nothing to calculate");
                };

                for other in values {
                    if (func == Func::Min && other.value < best.value)
                        || (func == Func::Max && other.value > best.value)
                    {
                        best = Quantity {
                            hint: best.hint.clone().or(other.hint),
                            ..other
                        };
                    }
                }

                return Ok(Value::Number(best));
            }
            Func::Mod => {
                let (a, b) = (self.node(&args[0])?, self.node(&args[1])?);
                let (left, right) = (&args[0], &args[1]);
                return self.each_two((a, left), (b, right), &mut |run, a, b| {
                    let (a, b) = run.pair(
                        (as_number(a)?, left),
                        (as_number(b)?, right),
                        "divided one by the other",
                        false,
                    )?;

                    if b.value == 0.0 {
                        return Err(Fault::DividesByZero);
                    }

                    number(Quantity {
                        value: a.value - b.value * snapped(a.value / b.value).floor(),
                        ..a
                    })
                });
            }
            Func::IfError => {
                // What has no real value still gives the other one, as before there were complex numbers
                let keeps = std::mem::replace(&mut self.keeps, Keeps::Real);
                let first = self.node(&args[0]);
                self.keeps = keeps;
                return match first {
                    // What never ends is not put right by another value
                    Err(fault) if !matches!(fault, Fault::TooLong | Fault::Loop(_)) => {
                        self.node(&args[1])
                    }
                    value => value,
                };
            }
            Func::Sum
            | Func::Average
            | Func::Median
            | Func::Count
            | Func::Product
            | Func::Mode
            | Func::Spread
            | Func::Var
            | Func::Stdev
            | Func::Pvar
            | Func::Pstdev
            | Func::Iqr
            | Func::Values => {
                return self.summary(func, args);
            }
            Func::Quantile => return self.quantile(&args[0], &args[1]),
            Func::WeightedMean => return self.weighted(&args[0], &args[1]),
            _ => {}
        }

        let value = self.node(&args[0])?;
        // round(2.345, 2): as many figures kept after the point, or before it when below 0
        let digits = match args.get(1) {
            Some(digits) => snapped(self.number(digits)?.value),
            None => 0.0,
        };

        self.each(value, &mut |run, value| {
            complex::one(func, &value, run.keeps)
                .unwrap_or_else(|| one(func, as_number(value)?, digits))
        })
    }

    // The values of a summary's lists and numbers, each with the part it comes from
    fn gather(&mut self, args: &'f [Node]) -> Result<Vec<(Quantity, &'f Node)>, Fault> {
        let mut values = Vec::with_capacity(args.len());

        for arg in args {
            match self.node(arg)? {
                Value::List(list) if list.tests => {
                    return Err(not_a_number(&Value::Test(Test {
                        holds: true,
                        over: None,
                    })));
                }
                Value::List(list) => {
                    self.step(list.len() as u64)?;
                    values.extend(list.values.iter().map(|value| (list.quantity(*value), arg)));
                }
                value => values.push((as_number(value)?, arg)),
            }
        }

        Ok(values)
    }

    // The summaries of a list of values (item 16), each in the unit of the first that says one
    fn summary(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        if func == Func::Count {
            let mut count = 0;

            for arg in args {
                count += match self.node(arg)? {
                    Value::List(list) => list.len(),
                    Value::Pairs(pairs) => pairs.0.len(),
                    Value::Function(_) | Value::Plot(_) | Value::Surfaces(_) | Value::Law(_) => {
                        return refused("A function has no values to count");
                    }
                    _ => 1,
                };
            }

            return number(Quantity::plain(count as f64));
        }

        let gathered = self.gather(args)?;

        if func == Func::Product {
            let mut product = Quantity::plain(1.0);

            for (value, _) in gathered {
                product = times(product, value, Op::Mul)?;
            }

            return number(product);
        }

        let verb = if func == Func::Values {
            "put in one list"
        } else {
            "added"
        };
        let all = self.together(gathered, verb, func == Func::Sum)?;

        if func == Func::Values {
            return Ok(Value::List(list_of(&all)));
        }

        // In the unit of the first that says one
        let Some(leads) = all
            .iter()
            .find(|one| one.hint.is_some())
            .or_else(|| all.iter().find(|one| !one.is_plain()))
            .or(all.first())
            .cloned()
        else {
            return refused("There is nothing to calculate");
        };
        let count = all.len();
        let sorted = || {
            let mut sorted: Vec<f64> = all.iter().map(|one| one.value).collect();
            sorted.sort_by(f64::total_cmp);
            sorted
        };
        let mean = all.iter().map(|one| one.value).sum::<f64>() / count as f64;
        let squares = || {
            all.iter()
                .map(|one| (one.value - mean).powi(2))
                .sum::<f64>()
        };
        let needs_two = |name: &str| {
            Err(Fault::Refused(format!(
                "{name} needs 2 values or more: one value has no spread"
            )))
        };

        let value = match func {
            Func::Median => {
                let sorted = sorted();
                let middle = count / 2;

                if count.is_multiple_of(2) {
                    f64::midpoint(sorted[middle - 1], sorted[middle])
                } else {
                    sorted[middle]
                }
            }
            Func::Sum => all.iter().map(|one| one.value).sum(),
            Func::Average => mean,
            Func::Mode => {
                let sorted = sorted();
                let (mut best, mut most, mut run) = (sorted[0], 1, 1);

                for at in 1..count {
                    let at_value = |value: f64| Quantity {
                        value,
                        ..leads.clone()
                    };

                    run = if equal(&at_value(sorted[at]), &at_value(sorted[at - 1])) {
                        run + 1
                    } else {
                        1
                    };

                    if run > most {
                        (best, most) = (sorted[at], run);
                    }
                }

                if most == 1 && count > 1 {
                    return refused("Each value is there once: there is no mode");
                }

                best
            }
            Func::Spread | Func::Iqr => {
                let sorted = sorted();
                let value = if func == Func::Spread {
                    sorted[count - 1] - sorted[0]
                } else {
                    quantile(&sorted, 0.75) - quantile(&sorted, 0.25)
                };

                return number(Quantity {
                    value,
                    ..apart(leads)
                });
            }
            Func::Var | Func::Pvar | Func::Stdev | Func::Pstdev => {
                let sample = matches!(func, Func::Var | Func::Stdev);

                if sample && count < 2 {
                    return needs_two(func.name());
                }

                let var = squares() / if sample { count - 1 } else { count } as f64;
                let unit = apart(leads);

                return if matches!(func, Func::Stdev | Func::Pstdev) {
                    number(Quantity {
                        value: var.sqrt(),
                        ..unit
                    })
                } else {
                    let squared = times(unit.clone(), unit, Op::Mul)?;
                    number(Quantity {
                        value: var,
                        ..squared
                    })
                };
            }
            _ => mean,
        };

        number(Quantity { value, ..leads })
    }

    // quantile(list, p): the value below which p of the values are
    fn quantile(&mut self, list: &'f Node, p: &'f Node) -> Result<Value, Fault> {
        let gathered = self.gather(std::slice::from_ref(list))?;
        let all = self.together(gathered, "added", false)?;
        let p = self.number(p)?;

        if !p.is_plain() || !(0.0..=1.0).contains(&p.value) {
            return refused("quantile takes a share from 0 to 1, as 0.25 or 25 %");
        }

        let Some(leads) = all.first().cloned() else {
            return refused("There is nothing to calculate");
        };
        let mut sorted: Vec<f64> = all.iter().map(|one| one.value).collect();
        sorted.sort_by(f64::total_cmp);

        number(Quantity {
            value: quantile(&sorted, p.value),
            ..list_of(&all).quantity(0.0)
        })
        .map(|value| match value {
            Value::Number(quantity) if quantity.hint.is_none() => Value::Number(Quantity {
                hint: leads.hint,
                ..quantity
            }),
            value => value,
        })
    }

    // weighted mean(values, weights)
    fn weighted(&mut self, values: &'f Node, weights: &'f Node) -> Result<Value, Fault> {
        let gathered = self.gather(std::slice::from_ref(values))?;
        let all = self.together(gathered, "added", false)?;
        let gathered = self.gather(std::slice::from_ref(weights))?;
        let by = self.together(gathered, "added", false)?;

        if all.len() != by.len() {
            return Err(Fault::Lengths {
                left: (line_of(values), all.len()),
                right: (line_of(weights), by.len()),
            });
        }

        let total: f64 = by.iter().map(|one| one.value).sum();

        if total == 0.0 {
            return Err(Fault::DividesByZero);
        }

        let Some(leads) = all.first().cloned() else {
            return refused("There is nothing to calculate");
        };
        let sum: f64 = all.iter().zip(&by).map(|(x, w)| x.value * w.value).sum();

        number(Quantity {
            value: sum / total,
            ..list_of(&all).quantity(0.0)
        })
        .map(|value| match value {
            Value::Number(quantity) if quantity.hint.is_none() => Value::Number(Quantity {
                hint: leads.hint,
                ..quantity
            }),
            value => value,
        })
    }

    // A range's two ends, whole numbers, and how many steps it has
    fn bounds(&mut self, range: &'f Range) -> Result<(i64, i64, i64), Fault> {
        let mut end = |node: &'f Node| -> Result<i64, Fault> {
            let value = snapped(self.number(node)?.value);
            let whole = value.fract() == 0.0 && value.abs() <= MAX_WHOLE;

            if !whole {
                return Err(Fault::Refused(
                    "A range goes from a whole number to a whole number".to_owned(),
                ));
            }

            Ok(value as i64)
        };
        let from = end(&range.from)?;
        let to = end(&range.to)?;
        let steps = (to - from + 1).max(0);

        if steps > MAX_STEPS {
            return Err(Fault::Refused(
                "A range has 100 000 steps at most".to_owned(),
            ));
        }

        Ok((from, to, steps))
    }

    fn endless(&mut self, node: &Node) -> Result<Value, Fault> {
        let reads = self.reads_of(std::slice::from_ref(node))?;
        endless_sum(node, &reads, self.letters_given())
    }

    fn sum(&mut self, body: &'f Node, range: &'f Range) -> Result<Value, Fault> {
        let (from, to, _) = self.bounds(range)?;
        let mut total: Option<Quantity> = None;
        // The terms that are complex, added apart: they have no unit
        let mut aside: Option<Value> = None;

        for k in from..=to {
            self.letters
                .push((&range.name, Value::Number(Quantity::plain(k as f64))));
            let value = self.node(body);
            self.letters.pop();
            let value = match value? {
                Value::Complex(own) => {
                    let before = aside.take().unwrap_or(Value::Number(Quantity::plain(0.0)));
                    let own = Value::Complex(own);
                    aside = complex::two(Op::Add, &before, &own, self.keeps).transpose()?;
                    continue;
                }
                value => as_number(value)?,
            };

            total = Some(match total {
                None => value,
                Some(total) => {
                    let (total, value) = self.pair((total, body), (value, body), "added", true)?;
                    finite(Quantity {
                        value: total.value + value.value,
                        ..total
                    })?
                }
            });
        }

        let total = Value::Number(total.unwrap_or_else(|| Quantity::plain(0.0)));

        match aside {
            Some(aside) => self.scalar(Op::Add, total, aside, body, body),
            None => Ok(total),
        }
    }

    fn over(&mut self, root: &'f Node, range: &'f Range) -> Result<Value, Fault> {
        let (from, to, cases) = self.bounds(range)?;
        let mut fails = None;
        let mut failed = Vec::new();

        // Every case is checked, not only up to the first that fails: the grid marks each false one
        for k in from..=to {
            self.letters
                .push((&range.name, Value::Number(Quantity::plain(k as f64))));
            let value = self.node(root);
            self.letters.pop();

            match value? {
                Value::Test(test) if test.holds => {}
                Value::Test(_) => {
                    fails.get_or_insert(k);

                    if failed.len() < crate::value::MAX_FAILED {
                        failed.push(k);
                    }
                }
                _ => {
                    return Err(Fault::Refused(
                        "Only a test is checked over a range".to_owned(),
                    ));
                }
            }
        }

        Ok(Value::Test(Test {
            holds: fails.is_none(),
            over: Some(Over {
                name: range.name.clone(),
                cases,
                fails,
                from,
                failed,
            }),
        }))
    }

    // [a, b, c] and its unit: numbers in one unit, or tests
    fn list(&mut self, items: &'f [Node], unit: Option<&Held>) -> Result<Value, Fault> {
        let mut numbers = Vec::with_capacity(items.len());
        let mut tests = Vec::new();

        for item in items {
            match self.node(item)? {
                Value::Number(quantity) => {
                    let quantity = match unit {
                        // As 10 % is: a tenth, not a value shown in per cent
                        Some(unit) if quantity.is_bare() && unit.is_percent() => {
                            Quantity::plain(quantity.value * unit.factor)
                        }
                        Some(unit) if quantity.is_bare() => {
                            self.let_go(Quantity::of(quantity.value, unit))
                        }
                        Some(unit) => {
                            return Err(Fault::Refused(format!(
                                "{} after a list is the unit of its numbers alone",
                                unit.text()
                            )));
                        }
                        None => quantity,
                    };
                    numbers.push((quantity, item));
                }
                Value::Test(test) => tests.push(test),
                // [values(Line A), 12 s]: a list in a list is spread in it, a list being one column
                // (docs/specs/plots-and-algebra.md, item 23)
                Value::List(inner) => {
                    if let Some(unit) = unit {
                        return Err(Fault::Refused(format!(
                            "{} after a list is the unit of its numbers alone",
                            unit.text()
                        )));
                    }

                    for at in 0..inner.len() {
                        match inner.item(at) {
                            Value::Number(quantity) => numbers.push((quantity, item)),
                            Value::Test(test) => tests.push(test),
                            _ => {}
                        }
                    }
                }
                Value::Complex(_) => {
                    return refused("A list holds real numbers, and one of these is complex");
                }
                _ => return refused("A list holds numbers or tests, not functions"),
            }
        }

        if !tests.is_empty() && !numbers.is_empty() {
            return refused("A list holds numbers or tests, not both");
        }

        if !tests.is_empty() {
            let mut made = Made::new(tests.len());

            for one in tests {
                made.push(Value::Test(one))?;
            }

            return Ok(made.done());
        }

        let all = self.together(numbers, "put in one list", false)?;
        Ok(Value::List(list_of(&all)))
    }

    // [k^2, k = 1..10]: a formula calculated for each value of a letter
    fn build(&mut self, body: &'f Node, name: &'f str, over: &'f Node) -> Result<Value, Fault> {
        let list = match self.node(over)? {
            Value::List(list) => list,
            Value::Number(quantity) => list_of(&[quantity]),
            _ => return refused("A list is made over a range or a list: [k^2, k = 1..10]"),
        };
        let mut made = Made::new(list.len());

        for at in 0..list.len() {
            self.step(1)?;
            self.letters.push((name, list.item(at)));
            let value = self.node(body);
            self.letters.pop();
            made.push(value?)?;
        }

        Ok(made.done())
    }

    // 1..10, 0..1 step 0.1, 0 m..2 m step 50 cm
    fn span(
        &mut self,
        from_node: &'f Node,
        to_node: &'f Node,
        step_node: Option<&'f Node>,
    ) -> Result<Value, Fault> {
        let (from, to) = (self.number(from_node)?, self.number(to_node)?);
        let (from, to) = self.pair((from, from_node), (to, to_node), "put in one range", false)?;
        let step = match step_node {
            Some(node) => {
                let step = self.number(node)?;
                self.pair(
                    (from.clone(), from_node),
                    (step, node),
                    "put in one range",
                    true,
                )?
                .1
                .value
            }
            // One of the unit the range is written in: 0 mm..5 mm goes by millimetres
            None => {
                let one = if from.is_plain() {
                    1.0
                } else {
                    self.unit_beside(from_node, &from).factor
                };

                if to.value < from.value { -one } else { one }
            }
        };

        if step == 0.0 {
            return refused("A range's step is not 0");
        }

        let length = (to.value - from.value) / step;

        if length < -1e-9 {
            return refused("The step goes away from the range's end");
        }

        let count = (length + 1e-9 * length.abs().max(1.0)).floor() + 1.0;

        if count > MAX_LIST as f64 {
            return refused("A list has 100 000 values at most");
        }

        let count = count as usize;
        self.step(count as u64)?;
        let unit = Quantity {
            hint: from.hint.clone().or(to.hint.clone()),
            ..from.clone()
        };
        let values: Vec<f64> = (0..count)
            .map(|at| {
                let value = from.value + step * at as f64;
                // The last one is the end typed, not a hair away from it
                if at + 1 == count && (value - to.value).abs() <= 1e-9 * step.abs() {
                    to.value
                } else {
                    value
                }
            })
            .collect();

        Ok(Value::List(List {
            values: values.into(),
            dims: unit.dims,
            hint: unit.hint,
            loose: unit.loose,
            tests: false,
        }))
    }

    // Times[1], Times[-1], Times[2..4]: counted from 1, from the end below 0
    fn index(&mut self, base: &'f Node, at: &'f Node) -> Result<Value, Fault> {
        let (list, solutions) = match self.node(base) {
            Ok(Value::List(list)) => (list, None),
            // The solutions of an equation, some of them complex: one of them is a number
            Err(Fault::Refused(why)) if why == TAKE_ONE && self.keeps != Keeps::Real => {
                let all = self.solutions(base)?;
                (List::plain(vec![0.0; all.len()]), Some(all))
            }
            value => {
                value?;
                return refused("Only a list has values to take by their place: L[1]");
            }
        };
        let count = list.len();
        let place = |value: Value| -> Result<usize, Fault> {
            let quantity = as_number(value)?;
            let whole = snapped(quantity.value);

            if !quantity.is_plain() || whole.fract() != 0.0 {
                return refused("A value's place is a whole number: L[1] is the first");
            }

            if whole == 0.0 {
                return refused("Values are counted from 1: the first is L[1], the last L[-1]");
            }

            let found = if whole > 0.0 {
                whole as usize - 1
            } else {
                count.wrapping_sub(whole.abs() as usize)
            };

            if whole.abs() > count as f64 || found >= count {
                return Err(Fault::Refused(format!(
                    "The list has {count} value{}: there is no value {}",
                    if count == 1 { "" } else { "s" },
                    figures(whole)
                )));
            }

            Ok(found)
        };

        match self.node(at)? {
            Value::List(_) if solutions.is_some() => refused(REAL),
            Value::List(places) => {
                let mut made = Made::new(places.len());

                for one in 0..places.len() {
                    self.step(1)?;
                    made.push(list.item(place(places.item(one))?))?;
                }

                Ok(made.done())
            }
            value => {
                let at = place(value)?;
                Ok(solutions.map_or_else(|| list.item(at), |mut all| all.swap_remove(at)))
            }
        }
    }

    // The solutions a line holds, or those of an equation solved there, each a number
    fn solutions(&mut self, base: &Node) -> Result<Vec<Value>, Fault> {
        let answer = match base {
            Node::Ref(Ref::Id(id)) => (self.lines.value)(*id)?,
            Node::Call(func, args) if func.is_algebra() => self.algebra(*func, args)?,
            _ => return refused(TAKE_ONE),
        };

        match answer {
            Value::Exact(answer) => each_solution(&answer),
            _ => refused(TAKE_ONE),
        }
    }

    // x -> x^2: a function, with the values of the lines its formula reads
    fn lambda(&mut self, letters: &'f [String], body: &'f Node) -> Result<Value, Fault> {
        let mut reads = Vec::new();

        for id in Formula::from(body.clone()).reads() {
            reads.push((id, (self.lines.value)(id)?));
        }

        Ok(Value::Function(Function {
            letters: letters.to_vec().into(),
            body: Arc::new(body.clone()),
            reads: reads.into(),
            order: 0,
            real: false,
        }))
    }

    // f(2), f(Times), f'(3)
    fn apply(&mut self, callee: &'f Node, args: &'f [Node]) -> Result<Value, Fault> {
        let Value::Function(function) = self.node(callee)? else {
            return refused("This is not a function: to multiply, write * (…)");
        };

        if args.len() != function.letters.len() {
            let count = function.letters.len();
            return Err(Fault::Refused(format!(
                "This function takes {count} value{}",
                if count == 1 { "" } else { "s" }
            )));
        }

        let mut values = Vec::with_capacity(args.len());

        for arg in args {
            values.push(self.node(arg)?);
        }

        let count = values.iter().find_map(|value| match value {
            Value::List(list) => Some(list.len()),
            _ => None,
        });
        let Some(count) = count else {
            return self.called(&function, values);
        };

        // Item by item, each list of the same length
        for (value, arg) in values.iter().zip(args) {
            if let Value::List(list) = value
                && list.len() != count
            {
                return Err(Fault::Lengths {
                    left: (None, count),
                    right: (line_of(arg), list.len()),
                });
            }
        }

        let mut made = Made::new(count);

        for at in 0..count {
            self.step(1)?;
            let items = values
                .iter()
                .map(|value| match value {
                    Value::List(list) => list.item(at),
                    value => value.clone(),
                })
                .collect();
            made.push(self.called(&function, items)?)?;
        }

        Ok(made.done())
    }

    // plot(sin(x), x = 0..6), with the steps of its own
    fn plot(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        let mut steps = PLOT_STEPS;
        let mut run = Run {
            lines: self.lines,
            loose: self.loose,
            steps: &mut steps,
            letters: self.letters.clone(),
            depth: self.depth,
            draws: self.draws,
            // A curve has a gap where it is not real, whatever is made of its roots after
            keeps: self.keeps.max(Keeps::Roots),
        };
        let made = if func == Func::Plot3d {
            run.raised(args)
        } else {
            run.plotted(args)
        };
        self.step((PLOT_STEPS - steps) / PLOT_SHARE)?;
        made
    }

    // Each function sampled over the range (plot.rs)
    fn plotted(&mut self, args: &'f [Node]) -> Result<Value, Fault> {
        let (curves, ranges) = plot_parts(args);
        let mut given: [Option<(Quantity, Quantity)>; 2] = [None, None];

        for (range, own) in ranges.iter().zip(&mut given) {
            *own = Some(self.ends(range)?);
        }

        let [range, height] = given;
        // The laws whose density or shares are drawn: they say what is worth seeing
        let mut chances = Vec::with_capacity(curves.len());

        for curve in curves {
            chances.push(self.chance(curve)?);
        }

        let data = self.data(curves, &chances)?;
        let seen = chances
            .iter()
            .flatten()
            .map(|(_, chance)| (chance.one.clone(), chance.law.ends()))
            .reduce(|(unit, a), (_, b)| (unit, (a.0.min(b.0), a.1.max(b.1))));
        // What is no function of x, and the room it asks for
        let (traces, room) = self.traces(curves, range.as_ref(), height.as_ref(), data.as_ref())?;
        let data = match (data, room) {
            (Some(data), Some(room)) => Some(data.with(room)?),
            (data, room) => data.or(room),
        };
        let (from, to) = match range.clone() {
            Some(ends) => ends,
            None => match data
                .as_ref()
                .and_then(|data| data.x.as_ref())
                .or(seen.as_ref())
            {
                Some((like, ends)) => {
                    let at = |value| Quantity {
                        value,
                        ..like.clone()
                    };
                    (at(ends.0), at(ends.1))
                }
                _ => (Quantity::plain(PLOT_RANGE.0), Quantity::plain(PLOT_RANGE.1)),
            },
        };

        if let Some(Data {
            x: Some((like, _)), ..
        }) = &data
        {
            same_unit(&from, like, "drawn together")?;
        }

        // The range it was zoomed or panned to
        let own = (from.value, to.value);
        let moved = self.lines.view.x;
        let (from, to) = match moved {
            Some((left, right)) => (
                Quantity {
                    value: left,
                    ..from
                },
                Quantity { value: right, ..to },
            ),
            None => (from, to),
        };
        // A circle is round: one step across is as long as one up, unless both ranges are said
        let mut focus = None;
        let mut whole = None;

        if let Some(data) = data.as_ref().filter(|_| !traces.is_empty())
            && !(range.is_some() && height.is_some())
            && from.dims == data.y.0.dims
        {
            let own = height
                .as_ref()
                .map_or(data.y.1, |(low, high)| (low.value, high.value));
            let up = self.lines.view.y.filter(|_| moved.is_some()).unwrap_or(own);
            let (seen, part) = widened((from.value, to.value), up);
            (whole, focus) = (Some(seen), Some(part));
        }

        let (from, to) = match whole {
            Some(seen) => (
                Quantity {
                    value: seen.x.0,
                    ..from
                },
                Quantity {
                    value: seen.x.1,
                    ..to
                },
            ),
            None => (from, to),
        };

        let mut functions = Vec::with_capacity(curves.len());
        let mut sources = Vec::with_capacity(curves.len());
        let mut marked = Vec::new();

        for (curve, chance) in curves.iter().zip(&chances) {
            if let Node::Ref(Ref::Local(word)) = curve
                && let Some(kind) = Marked::named(word)
            {
                marked.push(kind);
                continue;
            }

            if matches!(curve, Node::Call(func, _) if func.draws_lists())
                || chance.as_ref().is_some_and(is_counted)
                || is_equation(curve)
            {
                continue;
            }

            sources.push(curve.clone());
            functions.push(match self.node(curve)? {
                Value::Function(function) if function.letters.len() == 1 => {
                    self.named(function, &from)
                }
                // y = x^2
                Value::Function(function) if height_of(curve).is_some() => Function {
                    letters: function.letters[..1].into(),
                    body: Arc::new(height_of(curve).map_or(
                        Node::List {
                            items: Vec::new(),
                            unit: None,
                        },
                        |(_, own)| own.clone(),
                    )),
                    ..function
                },
                _ => return refused("A plot draws a function of one letter: plot(sin(x))"),
            });
        }

        if functions.is_empty() && data.is_none() {
            return refused("A plot draws a function of one letter: plot(sin(x))");
        }

        if marked.contains(&Marked::Intersections) && functions.len() + traces.len() < 2 {
            return refused("Intersections are between two curves: plot(f, g, intersections)");
        }

        // The first values, which say the unit and the height of the view
        let mut unit: Option<Quantity> = data.as_ref().map(|data| data.y.0.clone());
        let mut firsts: Vec<Samples> = Vec::with_capacity(functions.len());

        for function in &functions {
            let mut why = None;
            let mut samples = Samples::new();

            for x in plot::first_places(from.value, to.value) {
                let y = match self.sampled(function, &from, x) {
                    Ok(y) => {
                        let first = unit.get_or_insert_with(|| y.clone());
                        same_unit(first, &y, "drawn together")?;
                        Some(y.value)
                    }
                    Err(Fault::TooLong) => return Err(Fault::TooLong),
                    Err(fault) => {
                        why.get_or_insert(fault);
                        None
                    }
                };
                samples.push((x, y));
            }

            // Nowhere a value: why, as its formula alone would say it. Panned away from its curve, it is only empty
            if let Some(why) = why
                && moved.is_none()
                && samples.iter().all(|(_, y)| y.is_none())
            {
                return Err(why);
            }

            firsts.push(samples);
        }

        let said = height.as_ref().map(|(low, high)| (low.value, high.value));

        if let (Some((low, _)), Some(unit)) = (&height, &unit) {
            same_unit(unit, low, "drawn together")?;
        }

        let Some(view) = whole.map(|seen| seen.y).or_else(|| {
            self.lines
                .view
                .y
                .filter(|_| moved.is_some() || unit.is_some())
                .or(said)
                .or_else(|| {
                    let drawn = data.as_ref().map(|data| data.y.1);
                    match (plot::height(&firsts), drawn) {
                        (Some(a), Some(b)) => Some((a.0.min(b.0), a.1.max(b.1))),
                        (a, b) => a.or(b),
                    }
                })
        }) else {
            return refused("There is nothing to draw");
        };

        // Nothing of the curves in the view: their unit is that of the range they were written for
        if unit.is_none() {
            'found: for function in &functions {
                for x in plot::first_places(own.0, own.1) {
                    if let Ok(y) = self.sampled(function, &from, x) {
                        unit = Some(y);
                        break 'found;
                    }
                }
            }
        }

        let shown = plot::View {
            x: (from.value, to.value),
            y: view,
        };
        let mut pieces = Vec::new();
        let mut hatches = Vec::new();
        let up = data
            .as_ref()
            .map_or_else(|| Quantity::plain(0.0), |data| data.y.0.clone());

        for (nth, trace) in traces.iter().enumerate() {
            let (line, hatch) = self.trace(trace, nth, &shown, (&from, &up), focus.is_some())?;
            pieces.push(line);
            hatches.extend(hatch);
        }

        let data = data.map(|data| Data {
            pieces: pieces
                .into_iter()
                .chain(data.pieces.into_iter().map(|piece| Piece {
                    color: if piece.color == charts::INK {
                        piece.color
                    } else {
                        piece.color + traces.len() as u8
                    },
                    ..piece
                }))
                .chain(hatches)
                .collect(),
            fits: data
                .fits
                .into_iter()
                .map(|(at, kind, xs, ys)| (at + traces.len(), kind, xs, ys))
                .collect(),
            ..data
        });

        // A block keeps so many signs: its curves and its clouds share the points they may have
        let most = (plot::MOST_POINTS.saturating_sub(data.as_ref().map_or(0, Data::fixed))
            / (functions.len() + data.as_ref().map_or(0, Data::sharing)).max(1))
        .max(40);
        let drawn: Vec<_> = functions
            .iter()
            .zip(&firsts)
            .map(|(function, first)| {
                plot::curve(first, view, most, &mut |x| {
                    self.sampled(function, &from, x).ok().map(|y| y.value)
                })
            })
            .collect();
        let mut marks = self.marks(&marked, &functions, &firsts, &from, view)?;

        if !marked.is_empty() && !traces.is_empty() {
            let lines = data.as_ref().map_or(&[][..], |data| &data.pieces);
            marks.extend(self.traces_marks(
                &marked,
                (&functions, &firsts),
                (&traces, lines),
                (&from, &up),
                &shown,
            )?);
        }

        let letter = functions
            .iter()
            .zip(&sources)
            .find_map(|(_, source)| match source {
                Node::Lambda { letters, .. } => letters.first().cloned(),
                _ => None,
            })
            .or_else(|| Some(functions.first()?.letters[0].clone()))
            .or_else(|| {
                traces
                    .iter()
                    .find_map(|trace| trace.letters().map(|own| own[0].clone()))
            })
            .unwrap_or_default();
        let x = axis(&from, (from.value, to.value));
        let y = match &focus {
            // One unit for both, as one step is as long on each
            Some(_) => axis(&from, view),
            None => axis(&unit.unwrap_or_else(|| Quantity::plain(0.0)), view),
        };
        // The marks in the axes' units
        let turned = |value: f64, axis: &Axis, (low, high): (f64, f64)| {
            axis.from + (value - low) / (high - low) * (axis.to - axis.from)
        };
        let marks: Vec<Mark> = marks
            .into_iter()
            .map(|mark| Mark {
                x: turned(mark.x, &x, (from.value, to.value)),
                y: turned(mark.y, &y, view),
                ..mark
            })
            .collect();

        let (pieces, labels, mut titles) = match data.map(|mut data| {
            data.named_once(functions.is_empty() && traces.is_empty());
            data
        }) {
            Some(data) => data.placed(&x, &y, (from.value, to.value), view, functions.len(), most),
            None => (Vec::new(), Vec::new(), (None, None)),
        };

        if let Some(own) = traces.iter().find_map(Trace::letters)
            && functions.is_empty()
            && titles.1.is_none()
            && (own[1] != "y" || !y.unit.is_empty())
        {
            titles.1 = Some(Name::Words(own[1].clone()));
        }

        let lines = drawn
            .iter()
            .chain(pieces.iter().map(|piece| &piece.stretches));

        if lines
            .flatten()
            .map(|line| 2 * line.len() + 1)
            .sum::<usize>()
            > MOST_SIGNS
        {
            return refused(
                "There is too much to draw at once: write shorter ranges, x = a..b, y = c..d",
            );
        }

        Ok(Value::Plot(Box::new(Plot {
            pieces: pieces.into(),
            labels: labels.into(),
            titles,
            focus,
            x,
            y,
            view: plot::View {
                x: (from.value, to.value),
                y: view,
            },
            curves: drawn.into(),
            sources: sources.into(),
            letter,
            marks: marks.into(),
        })))
    }

    // plot3d(sin(x) cos(y), x = 0..6, y = 0..6): each function sampled over a grid (surface.rs)
    fn raised(&mut self, args: &'f [Node]) -> Result<Value, Fault> {
        let (parts, floor) = plot_parts(args);

        if parts.len() > surface::MOST_PARTS {
            return refused("plot3d draws four surfaces at most, one a colour");
        }

        let mut given = Vec::with_capacity(2);

        for range in floor {
            given.push(self.ends(range)?);
        }

        let moved = match (self.lines.view.x, self.lines.view.y) {
            (Some(x), Some(y)) => Some([x, y]),
            _ => None,
        };
        let usual = || {
            (
                Quantity::plain(SURFACE_RANGE.0),
                Quantity::plain(SURFACE_RANGE.1),
            )
        };
        let mut floor = given.into_iter();
        let (x, y) = (
            floor.next().unwrap_or_else(usual),
            floor.next().unwrap_or_else(usual),
        );
        // Those of the letters the floor is drawn over, x and y unless a function or a range says others
        let mut letters: Option<Vec<String>> = None;
        let mut raised = Vec::with_capacity(parts.len());

        for part in parts {
            if let Node::Call(Func::Triple, own) = part {
                raised.push(self.triple(own)?);
                continue;
            }

            let function = match self.node(part)? {
                Value::Function(function) if function.letters.len() == 2 => {
                    // plot3d(P, U = 0..5, R = 1..2) names it, its letters unread
                    let at = vec![Value::Number(x.0.clone()), Value::Number(y.0.clone())];
                    let named = match self.called(&function, at) {
                        Ok(Value::Function(named)) if named.letters.len() != 2 => {
                            return refused(TWO_LETTERS);
                        }
                        Ok(Value::Function(named)) => Some(named),
                        _ => None,
                    };
                    letters.get_or_insert_with(|| function.letters.to_vec());
                    named.unwrap_or(function)
                }
                _ => return refused(TWO_LETTERS),
            };
            raised.push(Raised::Height(function));
        }

        // Each step as long on the three axes, as soon as one is placed by two letters: a circle is round. A height is
        // then placed by its own two, x and y
        let equal = raised
            .iter()
            .any(|one| matches!(one, Raised::Placed { .. }));

        if equal {
            for one in &mut raised {
                if let Raised::Height(function) = one {
                    *one = Raised::Placed {
                        functions: vec![function.clone()],
                        ends: [x.clone(), y.clone()],
                    };
                }
            }

            return self.placed(parts, raised, letters, moved);
        }

        let floor = moved.unwrap_or([(x.0.value, x.1.value), (y.0.value, y.1.value)]);
        let forms = vec![surface::Form::Heights; raised.len()];
        let functions: Vec<Function> = raised
            .into_iter()
            .filter_map(|one| match one {
                Raised::Height(function) => Some(function),
                Raised::Placed { .. } => None,
            })
            .collect();
        let likes = (&x.0, &y.0);
        let mut side = surface::side_of(&forms, 0);

        loop {
            let mut unit: Option<Quantity> = None;
            let mut why = None;
            let mut values = Vec::with_capacity(functions.len());

            for function in &functions {
                let own = surface::grid(floor, side, &mut |x, y| {
                    self.over_floor(function, likes, (x, y))
                });
                let mut found = Vec::with_capacity(own.len());

                for value in own {
                    found.push(match value {
                        Ok(value) => {
                            let first = unit.get_or_insert_with(|| value.clone());
                            same_unit(first, &value, "drawn together")?;
                            Some(value.value)
                        }
                        Err(Fault::TooLong) => return Err(Fault::TooLong),
                        Err(fault) => {
                            why.get_or_insert(fault);
                            None
                        }
                    });
                }

                // Nowhere a height: why, as its formula alone would say it. Moved away from it, it is only empty
                if moved.is_none()
                    && found.iter().all(Option::is_none)
                    && let Some(why) = why.take()
                {
                    return Err(why);
                }

                values.push(found);
            }

            let met: Vec<f64> = values.iter().flatten().copied().flatten().collect();
            let seen = surface::spread(met).unwrap_or((-1.0, 1.0));
            let like = unit.unwrap_or_else(|| Quantity::plain(0.0));
            let tall = self.lines.view.tall.unwrap_or_else(|| {
                let (low, high) = seen;
                // A level surface stands in the middle
                let (low, high) = if high - low > 1e-9 * low.abs().max(high.abs()) {
                    (low, high)
                } else {
                    let room = low.abs().max(high.abs()).max(1e-300) / 2.0;
                    let room = if low == 0.0 && high == 0.0 { 1.0 } else { room };
                    (low - room, high + room)
                };
                in_steps(&like, (low, high), (high - low) / 4.0)
            });
            let room = surface::Room::new([floor[0], floor[1], tall], false);
            let mut made = Vec::with_capacity(functions.len());

            for (function, values) in functions.iter().zip(&values) {
                made.push(surface::heights(values, side, &room, &mut |x, y| {
                    self.over_floor(function, likes, (x, y))
                        .ok()
                        .map(|value| value.value)
                }));
            }

            // Its steps spent, what is missing would be taken for a hole
            if *self.steps == 0 {
                return Err(Fault::TooLong);
            }

            let taken: usize = made
                .iter()
                .map(|part| surface::signs_of(part.form, &part.cuts))
                .sum();

            if let Some(coarser) = surface::coarser(&forms, taken, side) {
                if coarser == 0 {
                    return refused(TOO_BROKEN);
                }

                side = coarser;
                continue;
            }

            let mut titles = letters.unwrap_or_else(|| vec!["x".to_owned(), "y".to_owned()]);
            titles.push("z".to_owned());
            return Ok(Value::Surfaces(Box::new(Surfaces {
                axes: [
                    axis(&x.0, floor[0]),
                    axis(&y.0, floor[1]),
                    axis(&like, tall),
                ],
                letters: [
                    std::mem::take(&mut titles[0]),
                    std::mem::take(&mut titles[1]),
                    std::mem::take(&mut titles[2]),
                ],
                view: plot::View {
                    x: floor[0],
                    y: floor[1],
                },
                height: tall,
                equal: false,
                turn: self.lines.view.turn,
                parts: made.into(),
                sources: parts.to_vec().into(),
            })));
        }
    }

    // A surface's three functions, and the ranges of their two letters
    fn triple(&mut self, own: &'f [Node]) -> Result<Raised, Fault> {
        let (functions, ranges) = plot_parts(own);
        let mut found = Vec::with_capacity(3);

        for function in functions {
            match self.node(function)? {
                Value::Function(function) if function.letters.len() == 2 => found.push(function),
                _ => return refused(TWO_LETTERS),
            }
        }

        let around = || (Quantity::plain(0.0), Quantity::plain(std::f64::consts::TAU));
        let ends = match ranges {
            [u, v] => [self.ends(u)?, self.ends(v)?],
            _ => [around(), around()],
        };
        Ok(Raised::Placed {
            functions: found,
            ends,
        })
    }

    // A height at a place of the floor
    fn over_floor(
        &mut self,
        function: &Function,
        (across, along): (&Quantity, &Quantity),
        (x, y): (f64, f64),
    ) -> Result<Quantity, Fault> {
        self.step(1)?;
        let at = |value: f64, like: &Quantity| {
            Value::Number(Quantity {
                value,
                ..like.clone()
            })
        };
        finite(as_number(
            self.called(function, vec![at(x, across), at(y, along)])?,
        )?)
    }

    // Where two letters place a surface: by three functions, or, of a height alone, over themselves
    fn place(
        &mut self,
        functions: &[Function],
        likes: (&Quantity, &Quantity),
        (u, v): (f64, f64),
    ) -> Result<[Quantity; 3], Fault> {
        if let [height] = functions {
            let z = self.over_floor(height, likes, (u, v))?;
            let at = |value: f64, like: &Quantity| Quantity {
                value,
                ..like.clone()
            };
            return Ok([at(u, likes.0), at(v, likes.1), z]);
        }

        Ok([
            self.over_floor(&functions[0], likes, (u, v))?,
            self.over_floor(&functions[1], likes, (u, v))?,
            self.over_floor(&functions[2], likes, (u, v))?,
        ])
    }

    // The surfaces of which one at least is placed by two letters: one step is as long on each axis
    fn placed(
        &mut self,
        parts: &'f [Node],
        raised: Vec<Raised>,
        letters: Option<Vec<String>>,
        moved: Option<[(f64, f64); 2]>,
    ) -> Result<Value, Fault> {
        let forms = vec![surface::Form::Placed; raised.len()];
        let mut side = surface::side_of(&forms, 0);

        loop {
            let mut like: Option<Quantity> = None;
            let mut why = None;
            let mut first = Vec::with_capacity(raised.len());

            for one in &raised {
                let Raised::Placed { functions, ends } = one else {
                    continue;
                };
                let likes = (&ends[0].0, &ends[1].0);
                let whole = [0, 1].map(|letter| (ends[letter].0.value, ends[letter].1.value));
                let found = surface::grid(whole, side, &mut |u, v| {
                    self.place(functions, likes, (u, v))
                });
                let mut spots = Vec::with_capacity(found.len());

                for place in found {
                    spots.push(match place {
                        Ok(place) => {
                            for own in &place {
                                let first = like.get_or_insert_with(|| own.clone());
                                same_unit(first, own, "drawn together")?;

                                // A zero goes with any unit, and says none
                                if first.is_nothing() {
                                    *first = own.clone();
                                }
                            }

                            Some(place.map(|own| own.value))
                        }
                        Err(Fault::TooLong) => return Err(Fault::TooLong),
                        Err(fault) => {
                            why.get_or_insert(fault);
                            None
                        }
                    });
                }

                if spots.iter().all(Option::is_none)
                    && let Some(why) = why.take()
                {
                    return Err(why);
                }

                first.push((whole, spots));
            }

            let like = like.unwrap_or_else(|| Quantity::plain(0.0));
            // What holds them, seen over the floor it was moved to
            let within = |spot: &surface::Spot| {
                moved.is_none_or(|floor| {
                    (0..2).all(|axis| (floor[axis].0..=floor[axis].1).contains(&spot[axis]))
                })
            };
            let own = [0, 1, 2].map(|axis| {
                let met: Vec<f64> = first
                    .iter()
                    .flat_map(|(_, spots)| spots.iter().flatten())
                    .filter(|spot| axis < 2 || within(spot))
                    .map(|spot| spot[axis])
                    .collect();
                surface::spread(met)
            });
            let floor = [0, 1].map(|axis| {
                moved
                    .map(|floor| floor[axis])
                    .or(own[axis])
                    .unwrap_or((-1.0, 1.0))
            });
            let wide = floor
                .iter()
                .map(|(low, high)| high - low)
                .fold(0.0, f64::max);
            let tall = own[2].unwrap_or((-wide / 4.0, wide / 4.0));
            let least = wide.max(if moved.is_none() {
                tall.1 - tall.0
            } else {
                0.0
            });
            let least = if least > 0.0 { least } else { 1.0 };
            let ends = if moved.is_some() {
                [
                    floor[0],
                    floor[1],
                    self.lines
                        .view
                        .tall
                        .unwrap_or_else(|| in_steps(&like, tall, least / 6.0)),
                ]
            } else {
                [floor[0], floor[1], tall].map(|ends| in_steps(&like, ends, least / 6.0))
            };
            let room = surface::Room::new(ends, true);
            let mut made = Vec::with_capacity(raised.len());

            for (one, (whole, mut spots)) in raised.iter().zip(first) {
                let Raised::Placed { functions, ends } = one else {
                    continue;
                };
                let likes = (&ends[0].0, &ends[1].0);
                let mut place = |u: f64, v: f64| {
                    self.place(functions, likes, (u, v))
                        .ok()
                        .map(|place| place.map(|own| own.value))
                };
                // Little of it seen: the grid is spent on that part
                let seen = surface::seen_part(whole, &spots, side, &room);

                if let Some(part) = seen {
                    spots = surface::grid(part, side, &mut place);
                }

                let ends_now = seen.unwrap_or(whole);
                let net = if functions.len() == 1 {
                    // A height among them keeps the lines of its floor, at the axes' numbers
                    [0, 1].map(|letter| {
                        let (from, to) = ends_now[letter];
                        let step = step_of(&like, least / 6.0);
                        let first = (from / step - 1e-9).ceil() * step;
                        ((first - from) / (to - from), step / (to - from))
                    })
                } else {
                    [(0, 12.0), (1, 6.0)].map(|(letter, most)| {
                        surface::lines_of(ends_now[letter], ends[letter].0.is_plain(), most)
                    })
                };
                made.push(surface::placed(
                    ends_now, &spots, side, &room, net, &mut place,
                ));
            }

            if *self.steps == 0 {
                return Err(Fault::TooLong);
            }

            let taken: usize = made
                .iter()
                .map(|part| surface::signs_of(part.form, &part.cuts))
                .sum();

            if let Some(coarser) = surface::coarser(&forms, taken, side) {
                if coarser == 0 {
                    return refused(TOO_BROKEN);
                }

                side = coarser;
                continue;
            }

            let mut titles = letters
                .unwrap_or_else(|| vec!["x".to_owned(), "y".to_owned()])
                .into_iter();
            let mut title = || titles.next().unwrap_or_default();
            return Ok(Value::Surfaces(Box::new(Surfaces {
                axes: room.ends.map(|ends| axis(&like, ends)),
                letters: [title(), title(), "z".to_owned()],
                view: plot::View {
                    x: room.ends[0],
                    y: room.ends[1],
                },
                height: room.ends[2],
                equal: true,
                turn: self.lines.view.turn,
                parts: made.into(),
                sources: parts.to_vec().into(),
            })));
        }
    }

    // What a plot draws of lists; None when it draws none
    fn data(
        &mut self,
        parts: &'f [Node],
        chances: &[Option<(Func, Chance)>],
    ) -> Result<Option<Data>, Fault> {
        let mut all: Option<Data> = None;

        for (part, chance) in parts.iter().zip(chances) {
            if let Some(chance) = chance.as_ref().filter(|chance| is_counted(chance)) {
                let data = counted(&chance.1, part);
                all = Some(match all.take() {
                    Some(before) => before.with(data)?,
                    None => data,
                });
                continue;
            }

            let Node::Call(func, args) = part else {
                continue;
            };

            // A path is followed apart (traces)
            if !func.draws_lists() || matches!(func, Func::Pair | Func::Polar) {
                continue;
            }

            if matches!(func, Func::Bars | Func::Boxplot | Func::Pie) && parts.len() > 1 {
                return Err(Fault::Refused(format!(
                    "{} is drawn alone: write it without plot",
                    func.name()
                )));
            }

            let mut data = self.drawn(*func, args)?;

            if let Some(before) = all.take() {
                data = before.with(data)?;
            }

            all = Some(data);
        }

        Ok(all)
    }

    // The law whose density or shares a part of a plot draws, None for any other part
    fn chance(&mut self, part: &'f Node) -> Result<Option<(Func, Chance)>, Fault> {
        if !matches!(
            part,
            Node::Ref(Ref::Id(_)) | Node::Call(Func::Pdf | Func::Cdf, _)
        ) {
            return Ok(None);
        }

        let Value::Function(function) = self.node(part)? else {
            return Ok(None);
        };

        Ok(match (&*function.body, function.reads.first()) {
            (Node::Call(func, _), Some((LAW_ID, Value::Law(chance)))) if function.order == 0 => {
                Some((*func, (**chance).clone()))
            }
            _ => None,
        })
    }

    // normal(12 s, 0.5 s): a law of chance, its numbers of one unit
    fn law(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        let a = self.number(&args[0])?;
        let b = match args.get(1) {
            Some(b) => self.number(b)?,
            None => Quantity::plain(0.0),
        };
        let bare = |quantity: &Quantity| {
            if quantity.is_plain() || quantity.loose {
                Ok(snapped(quantity.value))
            } else {
                refused("This law takes numbers without a unit")
            }
        };
        let one = |quantity: &Quantity| Quantity {
            value: 1.0,
            ..quantity.clone()
        };
        let (law, one) = match func {
            Func::Normal => {
                same_unit(&a, &b, "in one law")?;
                // A spread of 2 °C is two degrees apart, not 275 K
                let from = b.hint.as_ref().map_or(0.0, |hint| hint.offset);
                (Law::Normal(a.value, b.value - from), one(&a))
            }
            Func::Uniform => {
                same_unit(&a, &b, "in one law")?;
                (Law::Uniform(a.value, b.value), one(&a))
            }
            Func::Exponential => {
                let rate = Law::Exponential(a.value);
                rate.checked()
                    .map_err(|why| Fault::Refused(why.to_owned()))?;
                (rate, one(&times(Quantity::plain(1.0), a, Op::Div)?))
            }
            Func::Binomial => (Law::Binomial(bare(&a)?, b.value), Quantity::plain(1.0)),
            Func::Poisson => (Law::Poisson(bare(&a)?), Quantity::plain(1.0)),
            Func::Student => (Law::Student(bare(&a)?), Quantity::plain(1.0)),
            _ => (Law::Chi2(bare(&a)?), Quantity::plain(1.0)),
        };
        let law = law
            .checked()
            .map_err(|why| Fault::Refused(why.to_owned()))?;
        Ok(Value::Law(Box::new(Chance { law, one })))
    }

    fn law_in(&mut self, func: Func, part: &'f Node) -> Result<Chance, Fault> {
        match self.node(part)? {
            Value::Law(chance) => Ok(*chance),
            _ => Err(Fault::Refused(format!(
                "{0} takes a law of chance first: {0}(normal(0, 1), …)",
                func.name()
            ))),
        }
    }

    // pdf(law, x), cdf(law, x) and inverse(law, share), value by value; pdf(law) and cdf(law) are functions
    fn of_law(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        let chance = self.law_in(func, &args[0])?;
        let Some(at) = args.get(1) else {
            let read = Node::Ref(Ref::Id(LAW_ID));
            let letter = Node::Ref(Ref::Local("x".to_owned()));
            return Ok(Value::Function(Function {
                letters: vec!["x".to_owned()].into(),
                body: Arc::new(Node::Call(func, vec![read, letter])),
                reads: vec![(LAW_ID, Value::Law(Box::new(chance)))].into(),
                order: 0,
                real: false,
            }));
        };
        let values = self.node(at)?;

        self.each(values, &mut |run, value| {
            let own = as_number(value)?;

            if func == Func::Inverse {
                run.step(INVERSE_STEPS)?;

                if !(own.is_plain() || own.loose) || !(own.value > 0.0 && own.value < 1.0) {
                    return refused("inverse takes a share between 0 and 1");
                }

                return number(chance.of(chance.law.value_at(own.value)));
            }

            same_unit(&chance.one, &own, "read in one law")?;
            run.step(LAW_STEPS)?;

            if func == Func::Cdf {
                return number(Quantity::plain(chance.law.under(own.value)));
            }

            let density = Quantity::plain(chance.law.density(own.value));

            if chance.one.is_plain() {
                return number(density);
            }

            // "/s", not the hertz a frequency has
            let hint = chance
                .one
                .unit()
                .and_then(|unit| Unit::read(&format!("/{}", unit.text())).ok().flatten());
            let density = times(density, apart(chance.one.clone()), Op::Div)?;
            number(Quantity {
                hint: hint
                    .filter(|hint| hint.dims == density.dims)
                    .map(Arc::new)
                    .or(density.hint.clone()),
                ..density
            })
        })
    }

    // sample(law, 100): the same values each time its line is calculated
    fn sample(&mut self, args: &'f [Node]) -> Result<Value, Fault> {
        let chance = self.law_in(Func::Sample, &args[0])?;
        let count = snapped(self.number(&args[1])?.value);

        if count.fract() != 0.0 || !(1.0..=MAX_LIST as f64).contains(&count) {
            return refused("sample draws from 1 to 100 000 values");
        }

        let seed = match args.get(2) {
            Some(seed) => {
                let seed = snapped(self.number(seed)?.value);

                if seed.fract() != 0.0 || !(0.0..=MAX_WHOLE).contains(&seed) {
                    return refused(
                        "A sample's third value is a whole number: another one draws others",
                    );
                }

                seed as u64
            }
            None => 0,
        };
        self.step(count as u64)?;
        // Lines apart, and draws apart in one line, share no value
        let mixed = (self.lines.own as u64)
            .wrapping_mul(0xd6e8_feb8_6659_fd93)
            .wrapping_add(seed.wrapping_mul(0xa076_1d64_78bd_642f))
            .wrapping_add(self.draws.wrapping_mul(0xe703_7ed1_a0b4_28db));
        self.draws += 1;
        let mut made = Made::new(count as usize);

        for value in chance.law.drawn(count as usize, mixed) {
            made.push(number(chance.of(value))?)?;
        }

        Ok(made.done())
    }

    // The numbers of a part, and what they are measured in
    fn column(&mut self, part: &'f Node) -> Result<(Vec<f64>, Quantity), Fault> {
        let gathered = self.gather(std::slice::from_ref(part))?;
        let all = list_of(&self.together(gathered, "put in one list", false)?);

        if all.is_empty() {
            return refused("There is nothing to draw");
        }

        Ok((all.values.to_vec(), all.quantity(0.0)))
    }

    // Two lists of as many values
    #[allow(clippy::type_complexity)]
    fn columns(
        &mut self,
        xs: &'f Node,
        ys: &'f Node,
    ) -> Result<((Vec<f64>, Quantity), (Vec<f64>, Quantity)), Fault> {
        let (x, y) = (self.column(xs)?, self.column(ys)?);

        if x.0.len() != y.0.len() {
            return Err(Fault::Lengths {
                left: (line_of(xs), x.0.len()),
                right: (line_of(ys), y.0.len()),
            });
        }

        Ok((x, y))
    }

    // One part drawn of lists
    fn drawn(&mut self, func: Func, args: &'f [Node]) -> Result<Data, Fault> {
        // A list by its name says what its axis is
        let title =
            |part: &Node| matches!(part, Node::Ref(Ref::Id(_))).then(|| Name::Source(part.clone()));

        match func {
            Func::Bars | Func::Pie => {
                let (values, unit, labels, name) = self.labelled(args)?;

                if func == Func::Pie {
                    if values.iter().any(|value| *value < 0.0) || values.iter().sum::<f64>() <= 0.0
                    {
                        return refused("A pie shows shares of a whole: no value under 0");
                    }

                    return Ok(Data {
                        pieces: charts::pie(&values, labels),
                        x: Some((Quantity::plain(0.0), (0.0, 1.0))),
                        y: (Quantity::plain(0.0), (0.0, 1.0)),
                        ..Data::default()
                    });
                }

                if values.len() > charts::MOST_BARS {
                    return refused(
                        "200 bars at most can be told apart: draw these values with line or histogram",
                    );
                }

                let count = values.len() as f64;
                // Past these, their names would not be read
                let each = values.len().div_ceil(MOST_NAMED);
                let piece = charts::bars(&values);
                let ends = piece.ends().map_or((0.0, 0.0), |(_, y)| y);
                Ok(Data {
                    pieces: vec![piece],
                    x: Some((Quantity::plain(0.0), (0.5 - 0.1 * count, count + 0.5))),
                    y: (unit, charts::room(ends, 0.12, 0.08)),
                    labels: labels
                        .into_iter()
                        .enumerate()
                        .step_by(each)
                        .map(|(nth, label)| (nth as f64 + 1.0, label))
                        .collect(),
                    titles: (None, name),
                    ..Data::default()
                })
            }
            Func::Histogram => {
                let (values, unit) = self.column(&args[0])?;
                let bins = match args.get(1) {
                    Some(bins) => {
                        let bins = snapped(self.number(bins)?.value);

                        if bins.fract() != 0.0 || !(1.0..=charts::MOST_BINS as f64).contains(&bins)
                        {
                            return refused("A histogram has from 1 to 500 bins");
                        }

                        Some(bins as usize)
                    }
                    None => None,
                };
                enough(values.len(), "A histogram")?;
                // Round numbers in the unit the axis is written in
                let widest = values
                    .iter()
                    .fold(0.0_f64, |most, value| most.max(value.abs()));
                let shown = Quantity {
                    value: widest,
                    ..unit.clone()
                }
                .unit();
                let (factor, offset) = shown.map_or((1.0, 0.0), |unit| (unit.factor, unit.offset));
                let own: Vec<f64> = values.iter().map(|one| (one - offset) / factor).collect();
                let mut piece = charts::histogram(&own, bins);

                for point in piece.stretches.iter_mut().flatten() {
                    point.0 = point.0 * factor + offset;
                }

                let (x, y) = piece.ends().unwrap_or_default();
                Ok(Data {
                    pieces: vec![piece],
                    x: Some((unit, charts::room(x, 0.1, 0.04))),
                    y: (Quantity::plain(0.0), charts::room(y, 0.12, 0.08)),
                    titles: (title(&args[0]), Some(Name::Words("count".to_owned()))),
                    ..Data::default()
                })
            }
            Func::Boxplot => {
                if args.len() > charts::MOST_BOXES {
                    return refused("A box plot shows 40 lists at most");
                }

                let mut lists = Vec::with_capacity(args.len());
                let mut unit: Option<Quantity> = None;
                let mut labels = Vec::with_capacity(args.len());

                for (nth, arg) in args.iter().enumerate() {
                    let (mut values, own) = self.column(arg)?;
                    enough(values.len(), "A box plot")?;
                    same_unit(
                        unit.get_or_insert_with(|| own.clone()),
                        &own,
                        "drawn together",
                    )?;
                    values.sort_by(f64::total_cmp);
                    lists.push(values);
                    let label = called(arg).unwrap_or_else(|| {
                        Name::Words(if args.len() > 1 {
                            (nth + 1).to_string()
                        } else {
                            String::new()
                        })
                    });
                    labels.push((nth as f64 + 1.0, label));
                }

                let count = lists.len() as f64;
                let ends = lists
                    .iter()
                    .map(|list| (list[0], list[list.len() - 1]))
                    .reduce(|a, b| (a.0.min(b.0), a.1.max(b.1)))
                    .unwrap_or_default();
                Ok(Data {
                    pieces: charts::boxes(&lists, &quantile),
                    x: Some((Quantity::plain(0.0), (0.5 - 0.1 * count, count + 0.5))),
                    y: (
                        unit.unwrap_or_else(|| Quantity::plain(0.0)),
                        charts::room(ends, 0.16, 0.08),
                    ),
                    labels,
                    ..Data::default()
                })
            }
            _ => {
                let ((xs, x), (ys, y), titles) = match args {
                    [both] if let Some((xs, ys)) = self.pairs_in(both)? => {
                        let titles = match both {
                            Node::Call(Func::Zip, of) => (title(&of[0]), title(&of[1])),
                            _ => (None, None),
                        };
                        (
                            (xs.values.to_vec(), xs.quantity(0.0)),
                            (ys.values.to_vec(), ys.quantity(0.0)),
                            titles,
                        )
                    }
                    [ys] => {
                        let own = self.column(ys)?;
                        let places = (1..=own.0.len()).map(|nth| nth as f64).collect();
                        ((places, Quantity::plain(0.0)), own, (None, title(ys)))
                    }
                    args => {
                        let (x, y) = self.columns(&args[0], &args[1])?;
                        (x, y, (title(&args[0]), title(&args[1])))
                    }
                };
                let points: Vec<(f64, f64)> = xs.iter().copied().zip(ys.iter().copied()).collect();
                let kind = if func == Func::Joined {
                    Kind::Line
                } else {
                    Kind::Dots
                };
                let mut piece = Piece::new(kind, vec![points]);

                // One point is no line
                if piece.stretches[0].len() < 2 {
                    piece.kind = Kind::Dots;
                }

                let (across, up) = piece.ends().unwrap_or_default();
                let fit = match args.get(2) {
                    Some(Node::Ref(Ref::Local(word))) => Fitted::named(word),
                    _ => None,
                };
                let mut pieces = vec![piece];

                if let Some(kind) = fit {
                    let fit = Fit::of(kind, &xs, &ys).map_err(Fault::Refused)?;
                    pieces.push(Piece {
                        color: 1,
                        ..Piece::new(Kind::Line, vec![fit.line(across)])
                    });
                }

                Ok(Data {
                    fits: fit.map(|kind| (1, kind, xs, ys)).into_iter().collect(),
                    pieces,
                    x: Some((x, charts::room(across, 0.1, 0.08))),
                    y: (y, charts::room(up, 0.1, 0.08)),
                    titles,
                    ..Data::default()
                })
            }
        }
    }

    // The values of bars or of a pie, what each is called, and what they all are: a list of labels then the values, a
    // list, or values one by one, by their own names
    #[allow(clippy::type_complexity)]
    fn labelled(
        &mut self,
        args: &'f [Node],
    ) -> Result<(Vec<f64>, Quantity, Vec<Name>, Option<Name>), Fault> {
        let title =
            |part: &Node| matches!(part, Node::Ref(Ref::Id(_))).then(|| Name::Source(part.clone()));
        let counted = |nth: usize| Name::Words((nth + 1).to_string());

        if let [labels, values] = args {
            let words = match labels {
                Node::List { items, unit: None } => items
                    .iter()
                    .map(|item| match item {
                        Node::Ref(Ref::Local(word)) => Ok(Name::Words(word.clone())),
                        Node::Ref(Ref::Id(_)) => Ok(Name::Source(item.clone())),
                        item => Ok(Name::Words(self.node(item)?.shown(None).text())),
                    })
                    .collect::<Result<Vec<_>, Fault>>()
                    .map(Some)?,
                other => match self.node(other)? {
                    Value::List(list) => Some(
                        (0..list.len())
                            .map(|at| Name::Words(list.item(at).shown(None).text()))
                            .collect(),
                    ),
                    _ => None,
                },
            };

            if let Some(words) = words {
                let (held, unit) = self.column(values)?;

                if words.len() != held.len() {
                    return Err(Fault::Lengths {
                        left: (line_of(labels), words.len()),
                        right: (line_of(values), held.len()),
                    });
                }

                return Ok((held, unit, words, title(values)));
            }
        }

        let gathered = self.gather(args)?;
        let labels: Vec<Name> = match args {
            [Node::List { items, .. }] if items.len() == gathered.len() => items
                .iter()
                .enumerate()
                .map(|(nth, item)| called(item).unwrap_or_else(|| counted(nth)))
                .collect(),
            [_] => (0..gathered.len()).map(counted).collect(),
            _ if args.len() == gathered.len() => gathered
                .iter()
                .enumerate()
                .map(|(nth, (_, part))| called(part).unwrap_or_else(|| counted(nth)))
                .collect(),
            _ => (0..gathered.len()).map(counted).collect(),
        };
        let all = list_of(&self.together(gathered, "drawn together", false)?);

        if all.is_empty() {
            return refused("There is nothing to draw");
        }

        let whole = match args {
            [list] => title(list),
            _ => None,
        };
        Ok((all.values.to_vec(), all.quantity(0.0), labels, whole))
    }

    // linfit(xs, ys): the function x -> a + b x, its coefficients kept as values its formula reads, with their units
    fn fitted(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        let kind = match func {
            Func::PolyFit => {
                let degree = snapped(self.number(&args[2])?.value);

                if degree.fract() != 0.0 || !(1.0..=charts::MOST_DEGREE as f64).contains(&degree) {
                    return refused("polyfit takes a degree from 1 to 6");
                }

                Fitted::Poly(degree as usize)
            }
            Func::ExpFit => Fitted::Exp,
            Func::LogFit => Fitted::Log,
            Func::PowerFit => Fitted::Power,
            _ => Fitted::Poly(1),
        };
        let ((xs, x), (ys, y)) = self.columns(&args[0], &args[1])?;
        let fit = Fit::of(kind, &xs, &ys).map_err(Fault::Refused)?;
        let one = |like: &Quantity| Quantity {
            value: 1.0,
            ..apart(like.clone())
        };
        let (x, y) = (one(&x), one(&y));
        let letter = || Node::Ref(Ref::Local("x".to_owned()));
        let read = |nth: usize| Node::Ref(Ref::Id(FIT_ID + nth as i64));
        let both = |op: Op, a: Node, b: Node| Node::Binary(op, Box::new(a), Box::new(b));
        let by = |nth: usize, unit: Quantity| Quantity {
            value: fit.by[nth],
            ..unit
        };
        let mut reads = Vec::new();
        let mut keep = |quantity: Quantity| {
            reads.push((FIT_ID + reads.len() as i64, Value::Number(quantity)));
        };

        let body = match kind {
            Fitted::Poly(degree) => {
                let mut unit = y;
                let mut body = read(0);
                keep(by(0, unit.clone()));

                for power in 1..=degree {
                    unit = times(unit, x.clone(), Op::Div)?;
                    keep(by(power, unit.clone()));
                    let raised = both(
                        Op::Pow,
                        letter(),
                        Node::Number {
                            value: power as f64,
                            unit: None,
                            percent: false,
                        },
                    );
                    body = both(Op::Add, body, both(Op::Mul, read(power), raised));
                }

                body
            }
            Fitted::Exp => {
                keep(by(0, y));
                keep(by(1, times(Quantity::plain(1.0), x, Op::Div)?));
                let inner = both(Op::Mul, read(1), letter());
                both(Op::Mul, read(0), Node::Call(Func::Exp, vec![inner]))
            }
            Fitted::Log => {
                keep(by(0, y.clone()));
                keep(by(1, y));
                keep(x);
                let inner = both(Op::Div, letter(), read(2));
                let log = Node::Call(Func::Ln, vec![inner]);
                both(Op::Add, read(0), both(Op::Mul, read(1), log))
            }
            Fitted::Power => {
                keep(by(0, y));
                keep(by(1, Quantity::plain(1.0)));
                keep(x);
                let bare = both(Op::Div, letter(), read(2));
                both(Op::Mul, read(0), both(Op::Pow, bare, read(1)))
            }
        };
        reads.push((R2_ID, Value::Number(Quantity::plain(fit.r2))));

        Ok(Value::Function(Function {
            letters: vec!["x".to_owned()].into(),
            body: Arc::new(body),
            reads: reads.into(),
            order: 0,
            real: false,
        }))
    }

    // corr, cov and spearman of two lists
    fn two_lists(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        let ((mut xs, x), (mut ys, y)) = self.columns(&args[0], &args[1])?;
        let count = xs.len() as f64;

        if xs.len() < 2 {
            return Err(Fault::Refused(format!(
                "{} needs 2 values or more in each list",
                func.name()
            )));
        }

        if func == Func::Spearman {
            (xs, ys) = (ranks(&xs), ranks(&ys));
        }

        let mean = |values: &[f64]| values.iter().sum::<f64>() / count;
        let (mx, my) = (mean(&xs), mean(&ys));
        let sum = |f: &dyn Fn(f64, f64) -> f64| -> f64 {
            xs.iter().zip(&ys).map(|(x, y)| f(x - mx, y - my)).sum()
        };
        let both = sum(&|x, y| x * y);

        if func == Func::Cov {
            return number(Quantity {
                value: both / (count - 1.0),
                ..times(apart(x), apart(y), Op::Mul)?
            });
        }

        let spread = (sum(&|x, _| x * x) * sum(&|_, y| y * y)).sqrt();

        if spread == 0.0 {
            return refused("Values that are all the same go with nothing");
        }

        number(Quantity::plain((both / spread).clamp(-1.0, 1.0)))
    }

    // ttest, ztest and chi2test (hypothesis.rs): their lists brought to one unit, and what they answer
    fn hypothesis(&mut self, func: Func, args: &'f [Node]) -> Result<Tested, Fault> {
        let refuse = |why: String| Fault::Refused(why);

        if func == Func::Chi2Test {
            let ((observed, a), (expected, b)) = self.columns(&args[0], &args[1])?;

            if !(a.is_plain() || a.loose) || !(b.is_plain() || b.loose) {
                return refused("chi2test compares counts, that have no unit");
            }

            return hypothesis::counts(&observed, &expected, &figures).map_err(refuse);
        }

        let first = self.node(&args[0])?;
        let second = self.node(&args[1])?;

        if !matches!(first, Value::List(_)) {
            return Err(Fault::Refused(format!(
                "{0} takes a list first: {0}(Times, …)",
                func.name()
            )));
        }

        let count = match &first {
            Value::List(list) => list.len(),
            _ => 1,
        };
        let one_value = !matches!(second, Value::List(_));

        if func == Func::ZTest && !one_value {
            return refused(
                "ztest takes a list, the mean it may have and the standard deviation known",
            );
        }

        let mut all = self.spread_out(first, &args[0])?;
        all.extend(self.spread_out(second, &args[1])?);
        let all = self.together(all, "compared", false)?;
        let values: Vec<f64> = all.iter().map(|one| one.value).collect();
        let (own, other) = values.split_at(count);
        // The value said, in the unit of the list when it was typed without one
        let words = || {
            let said = &all[count];
            Quantity {
                hint: said
                    .hint
                    .clone()
                    .or(all.first().and_then(|one| one.hint.clone())),
                ..said.clone()
            }
            .shown(None)
            .text()
        };

        if func == Func::ZTest {
            let spread = self.number(&args[2])?;
            // Numbers without a unit are not guessed one from it
            if !bare(&spread) && !spread.loose && !all[count].loose {
                same_unit(&all[count], &spread, "compared")?;
            }

            // 2 °C of spread is two degrees apart, not 275 K
            let from = spread.hint.as_ref().map_or(0.0, |hint| hint.offset);
            let like = apart(all[count].clone());
            let (_, spread) = self.pair((like, &args[0]), (spread, &args[2]), "compared", true)?;
            return hypothesis::known_spread(own, other[0], spread.value - from, words())
                .map_err(refuse);
        }

        if one_value {
            hypothesis::one_mean(own, other[0], words()).map_err(refuse)
        } else {
            hypothesis::two_means(own, other).map_err(refuse)
        }
    }

    // The numbers of a value already calculated, each with the part it comes from
    fn spread_out(
        &mut self,
        value: Value,
        part: &'f Node,
    ) -> Result<Vec<(Quantity, &'f Node)>, Fault> {
        match value {
            Value::List(list) if list.tests => Err(not_a_number(&test(true))),
            Value::List(list) => {
                self.step(list.len() as u64)?;
                Ok(list
                    .values
                    .iter()
                    .map(|value| (list.quantity(*value), part))
                    .collect())
            }
            value => Ok(vec![(as_number(value)?, part)]),
        }
    }

    // What pvalue and statistic read: a test written there, or the line of one, as R2 reads a fit
    fn tested(&mut self, part: &'f Node) -> Result<Tested, Fault> {
        match part {
            Node::Call(func, args) if func.is_hypothesis() => self.hypothesis(*func, args),
            Node::Ref(Ref::Id(id)) => match (self.lines.value)(*id)? {
                Value::Tested(tested) => Ok(*tested),
                _ => refused(NO_TEST),
            },
            _ => refused(NO_TEST),
        }
    }

    // diff(Times): each value less the one before it. What is no list is derived, as diff always was
    fn differences(&mut self, part: &'f Node) -> Result<Value, Fault> {
        let list = match self.node(part) {
            Ok(Value::List(list)) => list,
            Ok(Value::Pairs(pairs)) => return Err(not_a_number(&Value::Pairs(pairs))),
            Err(fault) => return Err(fault),
            Ok(_) => {
                return match self.algebra(Func::Derive, std::slice::from_ref(part))? {
                    Value::Exact(answer) => self.answer_read(&answer),
                    Value::Number(own) => Ok(Value::Number(Quantity { known: None, ..own })),
                    value => Ok(value),
                };
            }
        };
        let list = numbers(list)?;

        if list.len() < 2 {
            return refused(
                "diff needs 2 values or more: it gives how far each is from the one before",
            );
        }

        self.step(list.len() as u64)?;
        let unit = apart(list.quantity(0.0));
        Ok(Value::List(List {
            values: orders::steps(&list.values).into(),
            hint: unit.hint,
            ..list
        }))
    }

    // The list functions of item 18 but diff (orders.rs); sort, reverse, filter and map take pairs as well
    fn ordered(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        let value = self.node(&args[0])?;

        if func == Func::Zip {
            let other = self.node(&args[1])?;
            let (Value::List(a), Value::List(b)) = (value, other) else {
                return refused("zip takes two lists: zip(xs, ys)");
            };

            if a.len() != b.len() {
                return Err(Fault::Lengths {
                    left: (line_of(&args[0]), a.len()),
                    right: (line_of(&args[1]), b.len()),
                });
            }

            return Ok(Value::Pairs(Box::new((a, b))));
        }

        let (list, beside) = match value {
            Value::List(list) => (list, None),
            Value::Pairs(pairs) => (pairs.0, Some(pairs.1)),
            _ => {
                return Err(Fault::Refused(format!(
                    "{0} takes a list: {0}({1})",
                    func.name(),
                    match func {
                        Func::Filter => "Times, t -> t < 12",
                        Func::Map => "Times, t -> t^2",
                        _ => "Times",
                    }
                )));
            }
        };
        self.step(list.len() as u64)?;

        let places = match func {
            Func::Sort => orders::sorted(&list),
            Func::Reverse => (0..list.len()).rev().collect(),
            Func::Unique if beside.is_none() => orders::firsts(&list),
            Func::CumSum if beside.is_none() => {
                let list = numbers(list)?;
                let values = orders::running(&list.values);

                if values.iter().any(|value| !value.is_finite()) {
                    return Err(Fault::TooLarge);
                }

                return Ok(Value::List(List {
                    values: values.into(),
                    ..list
                }));
            }
            Func::Unique | Func::CumSum => {
                return Err(Fault::Refused(format!(
                    "{} takes one list, not pairs",
                    func.name()
                )));
            }
            _ => {
                let by = self.node(&args[1])?;

                // filter(Times, Load > 3 N): the tests already made, one a value
                if let (Func::Filter, Value::List(tests)) = (func, &by)
                    && tests.tests
                {
                    if tests.len() != list.len() {
                        return Err(Fault::Lengths {
                            left: (line_of(&args[0]), list.len()),
                            right: (line_of(&args[1]), tests.len()),
                        });
                    }

                    (0..list.len())
                        .filter(|at| tests.values[*at] != 0.0)
                        .collect()
                } else {
                    let Value::Function(function) = by else {
                        return refused(if func == Func::Map {
                            "map takes a function after its list: map(Times, t -> t^2)"
                        } else {
                            "filter takes a test after its list: filter(Times, t -> t < 12)"
                        });
                    };
                    let letters = 1 + usize::from(beside.is_some());

                    if function.letters.len() != letters {
                        return refused(if letters == 1 {
                            "The function of one value has one letter: t -> …"
                        } else {
                            "The function of a pair has two letters: (x, y) -> …"
                        });
                    }

                    let mut made = Made::new(list.len());
                    let mut places = Vec::new();

                    for at in 0..list.len() {
                        self.step(1)?;
                        let mut given = vec![list.item(at)];
                        given.extend(beside.as_ref().map(|other| other.item(at)));
                        let own = self.called(&function, given)?;

                        if func == Func::Map {
                            made.push(own)?;
                        } else if as_test(own)? {
                            places.push(at);
                        }
                    }

                    if func == Func::Map {
                        return Ok(made.done());
                    }

                    places
                }
            }
        };

        let own = orders::taken(&list, &places);
        Ok(match beside {
            Some(other) => Value::Pairs(Box::new((own, orders::taken(&other, &places)))),
            None => Value::List(own),
        })
    }

    // The pairs a part gives, None when it gives anything else. Only what may give some is calculated for it, and chance
    // draws nothing more by it
    fn pairs_in(&mut self, part: &'f Node) -> Result<Option<(List, List)>, Fault> {
        if !matches!(part, Node::Ref(Ref::Id(_) | Ref::Local(_)))
            && !matches!(part, Node::Call(func, _) if func.orders())
        {
            return Ok(None);
        }

        let draws = self.draws;
        let value = self.node(part)?;

        let Value::Pairs(pairs) = value else {
            self.draws = draws;
            return Ok(None);
        };

        if pairs.0.is_empty() {
            return refused("There is nothing to draw");
        }

        Ok(Some((numbers(pairs.0)?, numbers(pairs.1)?)))
    }

    // The places a plot is asked to mark, those in its view
    fn marks(
        &mut self,
        marked: &[Marked],
        functions: &[Function],
        firsts: &[Samples],
        from: &Quantity,
        (bottom, top): (f64, f64),
    ) -> Result<Vec<Mark>, Fault> {
        let mut marks: Vec<Mark> = Vec::new();
        let tall = top - bottom;

        for (at, (function, first)) in functions.iter().zip(firsts).enumerate() {
            let mut value = |x: f64| self.sampled(function, from, x).ok().map(|y| y.value);
            let mut add = |x: f64, y: f64| {
                marks.push(Mark {
                    x,
                    y,
                    curve: Some(at),
                    exact: Default::default(),
                });
            };

            if marked.contains(&Marked::Roots) {
                for x in plot::roots(first, &mut value, tall) {
                    add(x, 0.0);
                }
            }

            if marked.contains(&Marked::Extrema) {
                for (x, y) in plot::extrema(first, &mut value, tall) {
                    add(x, y);
                }
            }
        }

        if marked.contains(&Marked::Intersections) {
            for (at, (one, first)) in functions.iter().zip(firsts).enumerate() {
                for (other, second) in functions.iter().zip(firsts).skip(at + 1) {
                    let apart: Samples = first
                        .iter()
                        .zip(second)
                        .map(|(a, b)| (a.0, a.1.zip(b.1).map(|(a, b)| a - b)))
                        .collect();
                    let mut value = |x: f64| {
                        let a = self.sampled(one, from, x).ok()?;
                        let b = self.sampled(other, from, x).ok()?;
                        Some(a.value - b.value)
                    };

                    for x in plot::roots(&apart, &mut value, tall) {
                        let y = self.sampled(one, from, x)?.value;
                        marks.push(Mark {
                            x,
                            y,
                            curve: None,
                            exact: Default::default(),
                        });
                    }
                }
            }
        }

        // The steps spent, some may have been left out
        self.step(1)?;
        marks.retain(|mark| (bottom..=top).contains(&mark.y));

        if from.dims == PLAIN {
            exact_marks(functions, &mut marks);
        }

        Ok(marks)
    }

    // A range's two ends, the smaller first
    fn ends(&mut self, range: &'f Node) -> Result<(Quantity, Quantity), Fault> {
        let Node::Span { from, to, .. } = range else {
            return refused("Write a range as x = 0..10");
        };
        let ends = (self.number(from)?, self.number(to)?);
        let (from, to) = self.pair((ends.0, from), (ends.1, to), "put in one range", false)?;

        if from.value >= to.value {
            return refused("A plot's range goes from the smaller to the larger: x = 0..10");
        }

        Ok((from, to))
    }

    // What a plot draws that is no function of x, and the room it takes: nothing drawn yet
    fn traces(
        &mut self,
        curves: &'f [Node],
        range: Option<&(Quantity, Quantity)>,
        height: Option<&(Quantity, Quantity)>,
        data: Option<&Data>,
    ) -> Result<(Vec<Trace>, Option<Data>), Fault> {
        let mut traces = Vec::new();
        let mut room: Option<Data> = None;

        for curve in curves {
            if matches!(curve, Node::Call(Func::Pair | Func::Polar, _)) {
                let (path, own) = self.followed(curve)?;
                add(&mut room, own)?;
                traces.push(path);
            } else if is_equation(curve) {
                traces.push(self.equation(curve)?);
            }
        }

        if !traces.iter().any(|trace| trace.letters().is_some()) {
            return Ok((traces, room));
        }

        // The unit of each axis, then where the equations hold
        let before = room.as_ref().or(data);
        let drawn = before.and_then(|data| data.x.clone().map(|x| (x, data.y.clone())));
        let across = range.map_or_else(
            || {
                drawn
                    .as_ref()
                    .map_or_else(|| Quantity::plain(0.0), |(x, _)| x.0.clone())
            },
            |(from, _)| from.clone(),
        );
        let up = match (height, &drawn) {
            (Some((low, _)), _) => low.clone(),
            (None, Some((_, y))) => y.0.clone(),
            (None, None) => across.clone(),
        };
        let wide = |(low, high): (f64, f64)| {
            let far = low.abs().max(high.abs());
            (-far, far)
        };
        let ends = |(low, high): &(Quantity, Quantity)| (low.value, high.value);
        let boxes: Vec<plot::View> = match (range.map(ends), height.map(ends), &drawn) {
            (Some(x), Some(y), _) => vec![plot::View { x, y }],
            (Some(x), None, _) => vec![plot::View { x, y: wide(x) }],
            (None, Some(y), _) => vec![plot::View { x: wide(y), y }],
            (None, None, Some((x, y))) => {
                // Around what else is drawn, then farther
                let far = [x.1.0, x.1.1, y.1.0, y.1.1]
                    .iter()
                    .fold(0.0_f64, |far, end| far.max(end.abs()));
                let square = |times: f64| plot::View {
                    x: (-far * times, far * times),
                    y: (-far * times, far * times),
                };
                vec![square(2.0), square(20.0)]
            }
            (None, None, None) => [10.0, 100.0, 1_000.0, 1.0, 0.1]
                .map(|far| plot::View {
                    x: (-far, far),
                    y: (-far, far),
                })
                .to_vec(),
        };

        for trace in &traces {
            let How::Equation { holds, .. } = &trace.how else {
                continue;
            };
            // x^2 = 4 m^2 holds nowhere, though a zero goes with any unit
            let any = (boxes[0].x.1 * 0.37, boxes[0].y.1 * 0.41);

            for (side, _) in &holds.sides {
                if let Err(Fault::Units { left, right, verb }) =
                    self.apart_at(side, any, (&across, &up))
                {
                    let verb = if verb == "subtracted" {
                        "compared"
                    } else {
                        verb
                    };
                    return Err(Fault::Units { left, right, verb });
                }
            }

            let mut why = None;
            let mut best: Option<(plot::View, traces::Seen)> = None;

            for view in &boxes {
                let seen = self.room_of(holds, view, (&across, &up), &mut why)?;

                let Some(seen) = seen else {
                    // Past the first box that holds some of it, nothing is looked for but farther
                    continue;
                };
                let whole = seen.past == [false; 4];

                if best.is_none() || whole {
                    best = Some((*view, seen));
                }

                if whole || view.x.1 < 10.0 {
                    break;
                }
            }

            // What is small in its box is looked at from nearer
            if range.is_none() && height.is_none() {
                for _ in 0..4 {
                    let Some((view, seen)) = best else { break };
                    let part = ((seen.x.1 - seen.x.0) / (view.x.1 - view.x.0))
                        .max((seen.y.1 - seen.y.0) / (view.y.1 - view.y.0));

                    if part > 0.4 || seen.past != [false; 4] {
                        break;
                    }

                    let near = plot::View {
                        x: charts::room(seen.x, 0.1, 0.1),
                        y: charts::room(seen.y, 0.1, 0.1),
                    };

                    match self.room_of(holds, &near, (&across, &up), &mut why)? {
                        Some(seen) => best = Some((near, seen)),
                        None => break,
                    }
                }
            }

            let Some((view, seen)) = best else {
                // A region may be the whole of the view
                let middle = (
                    f64::midpoint(boxes[0].x.0, boxes[0].x.1),
                    f64::midpoint(boxes[0].y.0, boxes[0].y.1),
                );

                if self.inside(holds, middle, (&across, &up)) {
                    add(
                        &mut room,
                        Data {
                            x: Some((across.clone(), boxes[0].x)),
                            y: (up.clone(), boxes[0].y),
                            ..Data::default()
                        },
                    )?;
                    continue;
                }

                // Zoomed or panned away from it, it is only empty
                if self.lines.view.x.is_some() && why.is_none() {
                    add(
                        &mut room,
                        Data {
                            x: Some((across.clone(), boxes[0].x)),
                            y: (up.clone(), boxes[0].y),
                            ..Data::default()
                        },
                    )?;
                    continue;
                }

                return Err(why.unwrap_or_else(|| {
                    Fault::Refused(
                        "No point was found: say where to look, x = a..b, y = c..d".to_owned(),
                    )
                }));
            };
            let fitted = |(low, high): (f64, f64), (least, most): (f64, f64), past: [bool; 2]| {
                let room = (high - low) * 0.1;
                (
                    if past[0] { least } else { low - room },
                    if past[1] { most } else { high + room },
                )
            };
            let [left, right, bottom, top] = seen.past;
            add(
                &mut room,
                Data {
                    x: Some((
                        across.clone(),
                        range.map_or_else(|| fitted(seen.x, view.x, [left, right]), ends),
                    )),
                    y: (
                        up.clone(),
                        height.map_or_else(|| fitted(seen.y, view.y, [bottom, top]), ends),
                    ),
                    ..Data::default()
                },
            )?;
        }

        Ok((traces, room))
    }

    // A path's functions, and its first places: (cos(t), sin(t)), polar(1 + cos(θ))
    fn followed(&mut self, part: &'f Node) -> Result<(Trace, Data), Fault> {
        let Node::Call(func, args) = part else {
            return refused("There is nothing to draw");
        };
        let polar = *func == Func::Polar;
        let mut functions = Vec::with_capacity(2);

        for own in args {
            if !matches!(own, Node::Span { .. }) {
                match self.node(own)? {
                    Value::Function(function) if function.letters.len() == 1 => {
                        functions.push(function);
                    }
                    _ => {
                        return refused(
                            "A path is written with functions of one letter: (cos(t), sin(t))",
                        );
                    }
                }
            }
        }

        let (from, to) = match args.last() {
            Some(range @ Node::Span { .. }) => self.ends(range)?,
            _ => (Quantity::plain(0.0), Quantity::plain(std::f64::consts::TAU)),
        };

        if polar && from.dims != Quantity::plain(0.0).dims {
            return refused("A polar curve turns by an angle: θ = 0..2 pi");
        }

        let mut path = Path {
            across: functions[0].clone(),
            up: functions.pop().unwrap_or_else(|| functions[0].clone()),
            polar,
            from: from.clone(),
            first: Vec::with_capacity(traces::PATH_PLACES + 1),
        };
        let mut why = None;
        let mut units: Option<(Quantity, Quantity)> = None;

        for step in 0..=traces::PATH_PLACES {
            let t = from.value + (to.value - from.value) * step as f64 / traces::PATH_PLACES as f64;
            let spot = match self.on_path(&path, t) {
                Ok((x, y)) => {
                    let (own_x, own_y) = units.get_or_insert_with(|| (x.clone(), y.clone()));
                    same_unit(own_x, &x, "drawn together")?;
                    same_unit(own_y, &y, "drawn together")?;
                    Some((x.value, y.value))
                }
                Err(Fault::TooLong) => return Err(Fault::TooLong),
                Err(fault) => {
                    why.get_or_insert(fault);
                    None
                }
            };
            path.first.push((t, spot));
        }

        let Some((x, y)) = units else {
            return Err(why.unwrap_or(Fault::TooLong));
        };
        let room = |one: fn((f64, f64)) -> f64| {
            let values: Samples = path
                .first
                .iter()
                .map(|(t, spot)| (*t, spot.map(one)))
                .collect();
            plot::height(&[values]).unwrap_or((-1.0, 1.0))
        };
        let data = Data {
            x: Some((x, room(|at| at.0))),
            y: (y, room(|at| at.1)),
            ..Data::default()
        };
        Ok((
            Trace {
                source: part.clone(),
                how: How::Path(path),
            },
            data,
        ))
    }

    fn on_path(&mut self, path: &Path, t: f64) -> Result<(Quantity, Quantity), Fault> {
        let first = self.sampled(&path.across, &path.from, t)?;

        if path.polar {
            let (sin, cos) = t.sin_cos();
            let at = |value| Quantity {
                value,
                ..first.clone()
            };
            return Ok((at(first.value * cos), at(first.value * sin)));
        }

        Ok((first, self.sampled(&path.up, &path.from, t)?))
    }

    // An equation or an inequality in the two letters of the axes
    fn equation(&mut self, part: &'f Node) -> Result<Trace, Fault> {
        let Value::Function(function) = self.node(part)? else {
            return refused("There is nothing to draw");
        };
        let mut sides = Vec::new();
        let tree = tree_of(&function.body, &mut sides)?;
        let sides = sides
            .into_iter()
            .map(|(body, cmp)| {
                let own = Function {
                    body: Arc::new(body),
                    ..function.clone()
                };
                (own, cmp)
            })
            .collect();
        Ok(Trace {
            source: part.clone(),
            how: How::Equation {
                letters: Arc::clone(&function.letters),
                holds: Holds { sides, tree },
            },
        })
    }

    // How far one side of an equation is from the other, at a place of the plane
    fn apart_at(
        &mut self,
        side: &Function,
        (x, y): traces::Spot,
        (across, up): (&Quantity, &Quantity),
    ) -> Result<f64, Fault> {
        self.step(1)?;
        let at = |value: f64, like: &Quantity| {
            Value::Number(Quantity {
                value,
                ..like.clone()
            })
        };
        let made = self.called(side, vec![at(x, across), at(y, up)])?;
        Ok(finite(as_number(made)?)?.value)
    }

    // Whether an inequality holds at a place; `said` gives the answer of one of its comparisons
    fn holds(
        &mut self,
        holds: &Holds,
        spot: traces::Spot,
        likes: (&Quantity, &Quantity),
        said: Option<(usize, bool)>,
    ) -> bool {
        let answers: Vec<bool> = holds
            .sides
            .iter()
            .enumerate()
            .map(|(nth, (side, cmp))| match said {
                Some((own, answer)) if own == nth => answer,
                _ => self
                    .apart_at(side, spot, likes)
                    .is_ok_and(|value| match cmp {
                        Cmp::Lt => value < 0.0,
                        Cmp::Le => value <= 0.0,
                        Cmp::Gt => value > 0.0,
                        Cmp::Ge => value >= 0.0,
                        Cmp::Eq | Cmp::Ne => false,
                    }),
            })
            .collect();
        holds.tree.answer(&answers)
    }

    fn inside(&mut self, holds: &Holds, spot: traces::Spot, likes: (&Quantity, &Quantity)) -> bool {
        self.holds(holds, spot, likes, None)
    }

    // The room an equation, or a region's border, takes in a view
    fn room_of(
        &mut self,
        holds: &Holds,
        view: &plot::View,
        likes: (&Quantity, &Quantity),
        why: &mut Option<Fault>,
    ) -> Result<Option<traces::Seen>, Fault> {
        let mut room: Option<traces::Seen> = None;
        let mut any = false;
        let mut first = None;

        for (side, cmp) in &holds.sides {
            let seen = if holds.is_region() {
                None
            } else if *cmp == Cmp::Eq {
                traces::found(view, &mut |spot| match self.apart_at(side, spot, likes) {
                    Ok(value) => {
                        any = true;
                        Some(value)
                    }
                    Err(fault) => {
                        first.get_or_insert(fault);
                        None
                    }
                })
            } else {
                continue;
            };
            room = match (room, seen) {
                (Some(a), Some(b)) => Some(a.with(b)),
                (a, b) => a.or(b),
            };
        }

        if holds.is_region() {
            for (side, _) in &holds.sides {
                match self.apart_at(side, (view.x.1 * 0.37, view.y.1 * 0.41), likes) {
                    Ok(_) => any = true,
                    Err(fault) => {
                        first.get_or_insert(fault);
                    }
                }
            }

            room = traces::found(view, &mut |spot| {
                Some(if self.inside(holds, spot, likes) {
                    1.0
                } else {
                    -1.0
                })
            });
        }

        self.step(1)?;

        if !any && room.is_none() {
            *why = why.take().or(first);
        }

        Ok(room)
    }

    // A trace drawn in a view: its line, and what fills its region
    fn trace(
        &mut self,
        trace: &Trace,
        nth: usize,
        view: &plot::View,
        likes: (&Quantity, &Quantity),
        round: bool,
    ) -> Result<(Piece, Option<Piece>), Fault> {
        let mut kind = Kind::Line;
        let mut hatch = None;
        let lines = match &trace.how {
            How::Path(path) => {
                let first = path.first.first().and_then(|(_, spot)| *spot);

                if first.is_some() && path.first.iter().all(|(_, spot)| *spot == first) {
                    // A place alone
                    kind = Kind::Dots;
                    vec![first.into_iter().collect()]
                } else {
                    traces::path(&path.first, view, &mut |t| {
                        let (x, y) = self.on_path(path, t).ok()?;
                        Some((x.value, y.value))
                    })
                    .into_iter()
                    .map(|line| line.into_iter().map(|(_, spot)| spot).collect())
                    .collect()
                }
            }
            How::Equation { holds, .. } => {
                let mut lines = Vec::new();

                for (own, (side, cmp)) in holds.sides.iter().enumerate() {
                    let mut drawn =
                        traces::contour(view, &mut |spot| self.apart_at(side, spot, likes).ok());

                    // Only where it changes the answer: a half disc has no line past its circle
                    if holds.sides.len() > 1 {
                        drawn = traces::kept_where(drawn, &mut |spot| {
                            self.holds(holds, spot, likes, Some((own, true)))
                                != self.holds(holds, spot, likes, Some((own, false)))
                        });
                    }

                    lines.extend(if matches!(cmp, Cmp::Lt | Cmp::Gt) {
                        traces::dashed(&drawn, view, MOST_DASHES)
                    } else {
                        drawn
                    });
                }

                if holds.sides.iter().any(|(_, cmp)| *cmp != Cmp::Eq) {
                    let mut count = if round { 2 * HATCHES } else { HATCHES };
                    let mut lines = Vec::new();

                    for _ in 0..4 {
                        lines = traces::hatched(view, count, nth.is_multiple_of(2), &mut |spot| {
                            self.inside(holds, spot, likes)
                        });

                        if lines.len() <= MOST_HATCHED {
                            break;
                        }

                        count = (count * MOST_HATCHED / lines.len()).max(6);
                    }

                    let mut piece = Piece::new(Kind::Hatch, lines);
                    piece.color = nth as u8;
                    hatch = Some(piece);
                }

                lines
            }
        };
        self.step(1)?;
        Ok((
            Piece {
                kind,
                color: nth as u8,
                stretches: lines,
                name: Some(Name::Source(trace.source.clone())),
            },
            hatch,
        ))
    }

    // The marks of what is no function of x: where it is at zero, turns, and meets the others
    fn traces_marks(
        &mut self,
        marked: &[Marked],
        (functions, firsts): (&[Function], &[Samples]),
        (traces, lines): (&[Trace], &[Piece]),
        likes: (&Quantity, &Quantity),
        view: &plot::View,
    ) -> Result<Vec<Mark>, Fault> {
        let mut marks: Vec<Mark> = Vec::new();
        let tall = view.y.1 - view.y.0;
        // The most a value is, for what is nothing beside it
        let most = |samples: &Samples| {
            samples
                .iter()
                .filter_map(|(_, value)| value.map(f64::abs))
                .fold(0.0_f64, f64::max)
        };

        for (nth, trace) in traces.iter().enumerate() {
            let curve = Some(functions.len() + nth);

            match &trace.how {
                How::Path(path) => {
                    let heights: Samples = path
                        .first
                        .iter()
                        .map(|(t, spot)| (*t, spot.map(|at| at.1)))
                        .collect();
                    let mut value = |t: f64| self.on_path(path, t).ok().map(|(_, y)| y.value);
                    let mut places = Vec::new();

                    if marked.contains(&Marked::Roots) {
                        places.extend(
                            plot::roots(&heights, &mut value, tall)
                                .into_iter()
                                .map(|t| (t, Some(0.0))),
                        );
                    }

                    if marked.contains(&Marked::Extrema) {
                        places.extend(
                            plot::extrema(&heights, &mut value, tall)
                                .into_iter()
                                .map(|(t, _)| (t, None)),
                        );
                    }

                    for (t, zero) in places {
                        let (x, y) = self.on_path(path, t)?;
                        marks.push(Mark {
                            x: x.value,
                            y: zero.unwrap_or(y.value),
                            curve,
                            exact: Default::default(),
                        });
                    }
                }
                How::Equation { holds, .. } => {
                    if marked.contains(&Marked::Extrema) {
                        return refused(
                            "extrema are marked on curves of x and on paths, not on an equation",
                        );
                    }

                    if marked.contains(&Marked::Roots) {
                        for (side, _) in &holds.sides {
                            let mut value = |x: f64| self.apart_at(side, (x, 0.0), likes).ok();
                            let samples: Samples = plot::first_places(view.x.0, view.x.1)
                                .map(|x| (x, value(x)))
                                .collect();

                            for x in plot::roots(&samples, &mut value, most(&samples)) {
                                marks.push(Mark {
                                    x,
                                    y: 0.0,
                                    curve,
                                    exact: Default::default(),
                                });
                            }
                        }
                    }
                }
            }

            if !marked.contains(&Marked::Intersections) {
                continue;
            }

            // With the functions of x
            for (function, _) in functions.iter().zip(firsts) {
                match &trace.how {
                    How::Path(path) => {
                        let mut value = |t: f64| {
                            let (x, y) = self.on_path(path, t).ok()?;
                            let own = self.sampled(function, likes.0, x.value).ok()?;
                            Some(y.value - own.value)
                        };
                        let samples: Samples =
                            path.first.iter().map(|(t, _)| (*t, value(*t))).collect();

                        for t in plot::roots(&samples, &mut value, tall) {
                            let (x, y) = self.on_path(path, t)?;
                            marks.push(Mark {
                                x: x.value,
                                y: y.value,
                                curve: None,
                                exact: Default::default(),
                            });
                        }
                    }
                    How::Equation { holds, .. } => {
                        for (side, _) in &holds.sides {
                            let mut value = |x: f64| {
                                let y = self.sampled(function, likes.0, x).ok()?;
                                self.apart_at(side, (x, y.value), likes).ok()
                            };
                            let samples: Samples = plot::first_places(view.x.0, view.x.1)
                                .map(|x| (x, value(x)))
                                .collect();

                            for x in plot::roots(&samples, &mut value, most(&samples)) {
                                let y = self.sampled(function, likes.0, x)?.value;
                                marks.push(Mark {
                                    x,
                                    y,
                                    curve: None,
                                    exact: Default::default(),
                                });
                            }
                        }
                    }
                }
            }

            // With the traces after it: near where their lines cross, then as near as numbers go
            for (other, with) in traces.iter().enumerate().skip(nth + 1) {
                let (Some(one), Some(second)) = (lines.get(nth), lines.get(other)) else {
                    continue;
                };

                for near in traces::met(&one.stretches, &second.stretches) {
                    let [(line, at, part), _] = near;
                    let (a, b) = (one.stretches[line][at], one.stretches[line][at + 1]);
                    let spot = (a.0 + (b.0 - a.0) * part, a.1 + (b.1 - a.1) * part);

                    if let Some(spot) = self.meeting(trace, with, spot, likes, view) {
                        marks.push(Mark {
                            x: spot.0,
                            y: spot.1,
                            curve: None,
                            exact: Default::default(),
                        });
                    }
                }
            }
        }

        self.step(1)?;
        let wide = view.x.1 - view.x.0;
        marks.retain(|mark| {
            (view.y.0..=view.y.1).contains(&mark.y) && (view.x.0..=view.x.1).contains(&mark.x)
        });
        // A circle's start and its end are one place
        let mut kept: Vec<Mark> = Vec::with_capacity(marks.len());

        for mark in marks {
            let same = |other: &Mark| {
                other.curve == mark.curve
                    && (other.x - mark.x).abs() < wide * 1e-6
                    && (other.y - mark.y).abs() < tall * 1e-6
            };

            if !kept.iter().any(same) {
                kept.push(mark);
            }
        }

        Ok(kept)
    }

    // Where two traces meet, near a place both go by
    fn meeting(
        &mut self,
        one: &Trace,
        other: &Trace,
        near: traces::Spot,
        likes: (&Quantity, &Quantity),
        view: &plot::View,
    ) -> Option<traces::Spot> {
        let (wide, tall) = (view.x.1 - view.x.0, view.y.1 - view.y.0);
        // The letter's value that brings a path the nearest
        let nearest = |path: &Path| {
            path.first
                .iter()
                .filter_map(|(t, spot)| {
                    let (x, y) = (*spot)?;
                    Some((((x - near.0) / wide).hypot((y - near.1) / tall), *t))
                })
                .min_by(|a, b| a.0.total_cmp(&b.0))
                .map(|(_, t)| t)
        };
        let size = |path: &Path| match (path.first.first(), path.first.last()) {
            (Some((from, _)), Some((to, _))) => (to - from) / 50.0,
            _ => 1.0,
        };

        match (&one.how, &other.how) {
            (How::Path(a), How::Path(b)) => {
                let start = (nearest(a)?, nearest(b)?);
                let at = traces::settled(start, (size(a), size(b)), &mut |(s, t)| {
                    let (p, q) = (self.on_path(a, s).ok()?, self.on_path(b, t).ok()?);
                    Some((p.0.value - q.0.value, p.1.value - q.1.value))
                })?;
                let (x, y) = self.on_path(a, at.0).ok()?;
                Some((x.value, y.value))
            }
            (How::Path(path), How::Equation { holds, .. })
            | (How::Equation { holds, .. }, How::Path(path)) => {
                let start = nearest(path)?;
                let mut best: Option<traces::Spot> = None;

                for (side, _) in &holds.sides {
                    // One letter alone: the second one is held at zero
                    let at = traces::settled((start, 0.0), (size(path), 1.0), &mut |(t, still)| {
                        let (x, y) = self.on_path(path, t).ok()?;
                        let own = self.apart_at(side, (x.value, y.value), likes).ok()?;
                        Some((own, still))
                    });

                    if let Some((t, _)) = at
                        && let Ok((x, y)) = self.on_path(path, t)
                    {
                        let spot = (x.value, y.value);
                        let far = |at: traces::Spot| {
                            ((at.0 - near.0) / wide).hypot((at.1 - near.1) / tall)
                        };

                        if best.is_none_or(|before| far(spot) < far(before)) {
                            best = Some(spot);
                        }
                    }
                }

                best
            }
            (How::Equation { holds: a, .. }, How::Equation { holds: b, .. }) => {
                let mut best: Option<traces::Spot> = None;
                let far = |at: traces::Spot| ((at.0 - near.0) / wide).hypot((at.1 - near.1) / tall);

                for (one, _) in &a.sides {
                    for (other, _) in &b.sides {
                        let at = traces::settled(near, (wide / 50.0, tall / 50.0), &mut |spot| {
                            Some((
                                self.apart_at(one, spot, likes).ok()?,
                                self.apart_at(other, spot, likes).ok()?,
                            ))
                        });

                        if let Some(spot) = at
                            && best.is_none_or(|before| far(spot) < far(before))
                        {
                            best = Some(spot);
                        }
                    }
                }

                best
            }
        }
    }

    // The function a plot draws: plot(f, x = 0..5) names it, its letter unread
    fn named(&mut self, function: Function, at: &Quantity) -> Function {
        match self.called(&function, vec![Value::Number(at.clone())]) {
            Ok(Value::Function(named)) if named.letters.len() == 1 => named,
            _ => function,
        }
    }

    // A function's value at a place of a plot's range
    fn sampled(&mut self, function: &Function, like: &Quantity, x: f64) -> Result<Quantity, Fault> {
        self.step(1)?;
        let x = Quantity {
            value: x,
            ..like.clone()
        };
        finite(as_number(self.called(function, vec![Value::Number(x)])?)?)
    }

    // A function calculated at its letters' values, or its derivative there
    fn called(&mut self, function: &Function, values: Vec<Value>) -> Result<Value, Fault> {
        if self.depth >= MAX_DEPTH {
            return Err(Fault::TooLong);
        }

        if function.order > 0 {
            let x = match values.into_iter().next() {
                Some(value) => as_number(value)?,
                None => return refused("A derivative is taken at a value: f'(2)"),
            };
            return self.derived(function, x, function.order).map(Value::Number);
        }

        if function.real && values.iter().any(|one| matches!(one, Value::Complex(_))) {
            return refused(
                "This function was worked out for a real number, and this one is complex",
            );
        }

        let reads = Arc::clone(&function.reads);
        let read = move |id: i64| -> Result<Value, Fault> {
            reads
                .iter()
                .find(|(own, _)| *own == id)
                .map(|(_, value)| value.clone())
                .ok_or(Fault::Waits(id))
        };
        let lines = Lines {
            value: &read,
            unit: &|_| None,
            view: plot::Kept::default(),
            own: self.lines.own,
        };
        let mut run = Run {
            lines: &lines,
            loose: self.loose,
            steps: &mut *self.steps,
            letters: function
                .letters
                .iter()
                .map(String::as_str)
                .zip(values)
                .collect(),
            depth: self.depth + 1,
            draws: self.draws,
            keeps: self.keeps,
        };
        let made = run.node(&function.body);
        self.draws = run.draws;
        made
    }

    // A function derived `order` times at x, by central differences: numbers until the exact maths
    fn derived(&mut self, function: &Function, x: Quantity, order: u8) -> Result<Quantity, Fault> {
        if order == 0 {
            let plain = Function {
                order: 0,
                ..function.clone()
            };
            return as_number(self.called(&plain, vec![Value::Number(x)])?);
        }

        let size = x.value.abs();
        let scale = if x.is_plain() {
            size.max(1.0)
        } else if size > 0.0 {
            size
        } else {
            1.0
        };
        let h = scale * if order == 1 { 6e-6 } else { 1e-4 };
        let up = self.derived(
            function,
            Quantity {
                value: x.value + h,
                ..x.clone()
            },
            order - 1,
        )?;
        let down = self.derived(
            function,
            Quantity {
                value: x.value - h,
                ..x.clone()
            },
            order - 1,
        )?;
        same_unit(&up, &down, "subtracted")?;
        let rise = apart(Quantity {
            value: up.value - down.value,
            loose: up.loose || down.loose,
            ..up
        });
        let run = apart(Quantity {
            value: 2.0 * h,
            ..x
        });

        times(rise, run, Op::Div)
    }
}

// A function of one number, as sin or round: `digits` the figures round keeps
fn one(func: Func, quantity: Quantity, digits: f64) -> Result<Value, Fault> {
    let x = quantity.value;
    // sin(5 m): the number is taken, and no unit is left to follow
    let followed = quantity.is_plain() && !quantity.loose;

    match func {
        Func::Abs => number(Quantity {
            value: x.abs(),
            ..quantity
        }),
        Func::Round | Func::Floor | Func::Ceil => {
            // Rounded in the unit it is shown in: round(2.4 mm) is 2 mm, not 0 m
            let unit = quantity.unit();
            let (factor, offset) = unit
                .as_ref()
                .map_or((1.0, 0.0), |unit: &Unit| (unit.factor, unit.offset));

            if digits.fract() != 0.0 || digits.abs() > 15.0 {
                return refused("The figures kept are a whole number from -15 to 15");
            }

            let scale = 10f64.powi(digits.abs() as i32);
            let scaled = |x: f64| if digits < 0.0 { x / scale } else { x * scale };
            let shown = snapped(scaled((x - offset) / factor));
            let rounded = match func {
                Func::Round => shown.round(),
                Func::Floor => shown.floor(),
                _ => shown.ceil(),
            };
            let rounded = if digits < 0.0 {
                rounded * scale
            } else {
                rounded / scale
            };

            number(Quantity {
                value: rounded * factor + offset,
                ..quantity
            })
        }
        Func::Sign => number(worth(
            if x == 0.0 { 0.0 } else { x.signum() },
            !quantity.loose,
        )),
        Func::Fact => {
            let n = snapped(x);

            // 171! is past the largest number
            if n.fract() != 0.0 || !(0.0..=170.0).contains(&n) {
                return refused("n! takes a whole number from 0 to 170");
            }

            number(worth(
                (2..=n as u32).map(f64::from).product::<f64>(),
                followed,
            ))
        }
        Func::Sqrt => {
            if x < 0.0 {
                return refused("A negative number has no square root");
            }

            if quantity.loose || quantity.dims.iter().any(|half| half % 2 != 0) {
                return number(Quantity::loose(x.sqrt()));
            }

            number(Quantity {
                value: x.sqrt(),
                dims: quantity.dims.map(|half| half / 2),
                hint: quantity
                    .hint
                    .as_ref()
                    .filter(|_| !quantity.is_plain())
                    .and_then(|hint| hint.power(1))
                    .map(Into::into),
                loose: false,
                known: None,
            })
        }
        _ => {
            let value = match func {
                Func::Sin => x.sin(),
                Func::Cos => x.cos(),
                Func::Tan => x.tan(),
                Func::Asin | Func::Acos if x.abs() > 1.0 + 1e-12 => {
                    return Err(Fault::Refused(format!(
                        "{} takes a number from -1 to 1",
                        func.name()
                    )));
                }
                Func::Asin => x.clamp(-1.0, 1.0).asin(),
                Func::Acos => x.clamp(-1.0, 1.0).acos(),
                Func::Atan => x.atan(),
                Func::Ln | Func::Log if x <= 0.0 => {
                    return Err(Fault::Refused(format!(
                        "{} takes a number above 0",
                        func.name()
                    )));
                }
                Func::Ln => x.ln(),
                Func::Log => x.log10(),
                _ => x.exp(),
            };

            number(worth(value, followed))
        }
    }
}

// A quantity raised to a power, its unit in whole halves
fn power(base: Quantity, exponent: Quantity) -> Result<Value, Fault> {
    let power = exponent.value;

    if base.value == 0.0 && power < 0.0 {
        return Err(Fault::DividesByZero);
    }

    let value = base.value.powf(power);

    if value.is_nan() {
        return Err(Fault::Refused(format!(
            "A negative number has no power {}",
            figures(power)
        )));
    }

    // An exponent with a unit, or a unit let go before: nothing left to follow
    if base.loose || exponent.loose || !exponent.is_plain() {
        return number(Quantity::loose(value));
    }

    if base.is_plain() {
        return number(Quantity::plain(value));
    }

    // A unit is raised in whole halves: m^2, m^0.5. Past them, as the 2/3 of Manning's, it is let go
    let halves = power * 2.0;

    if (halves - halves.round()).abs() > 1e-9 || halves.abs() > f64::from(MAX_HALVES) {
        return number(Quantity::loose(value));
    }

    let halves = halves.round() as i32;
    let mut dims = PLAIN;

    for (own, base) in dims.iter_mut().zip(base.dims) {
        let quarters = i32::from(base) * halves;

        match i8::try_from(quarters / 2) {
            Ok(half) if quarters % 2 == 0 && i32::from(half).abs() <= MAX_HALVES => *own = half,
            _ => return number(Quantity::loose(value)),
        }
    }

    number(Quantity {
        value,
        dims,
        hint: base
            .hint
            .as_ref()
            .and_then(|hint| hint.power(halves))
            .map(Into::into),
        loose: false,
        known: None,
    })
}

// One quantity by the other, or divided by it, with the unit that reads best
fn times(a: Quantity, b: Quantity, op: Op) -> Result<Quantity, Fault> {
    let sign = if op == Op::Mul { 1 } else { -1 };

    if op == Op::Div && b.value == 0.0 {
        return Err(Fault::DividesByZero);
    }

    // Nothing for half a second is nothing, not 0 s
    if a.is_nothing() || b.is_nothing() {
        return finite(Quantity::nothing());
    }

    let value = if op == Op::Mul {
        a.value * b.value
    } else {
        a.value / b.value
    };

    if a.loose || b.loose {
        return finite(Quantity::loose(value));
    }

    let hint = if bare(&b) {
        a.hint.clone()
    } else if bare(&a) && op == Op::Mul {
        b.hint.clone()
    } else {
        match (&a.hint, &b.hint) {
            (Some(left), Some(right)) => left.product(right, sign).map(Into::into),
            _ => None,
        }
    };

    finite(Quantity {
        value,
        dims: dims_of(&a.dims, &b.dims, sign)?,
        hint,
        loose: false,
        known: None,
    })
}

// An axis in the unit its farthest end reads best in
fn axis(like: &Quantity, (from, to): (f64, f64)) -> Axis {
    let widest = Quantity {
        value: from.abs().max(to.abs()),
        ..like.clone()
    };

    match widest.unit() {
        Some(unit) => Axis {
            from: (from - unit.offset) / unit.factor,
            to: (to - unit.offset) / unit.factor,
            unit: unit.text(),
        },
        None => Axis {
            from,
            to,
            unit: String::new(),
        },
    }
}

// The step an axis is counted by, near one of the SI's, a round one in the unit it is written in
fn step_of(like: &Quantity, least: f64) -> f64 {
    let factor = like.unit().map_or(1.0, |unit| unit.factor);
    surface::step_near(least / factor) * factor
}

// A range from one number of its axis to another, in the unit it is written in
fn in_steps(like: &Quantity, (low, high): (f64, f64), least: f64) -> (f64, f64) {
    let widest = Quantity {
        value: low.abs().max(high.abs()),
        ..like.clone()
    };
    let (factor, offset) = widest
        .unit()
        .map_or((1.0, 0.0), |unit| (unit.factor, unit.offset));
    let step = surface::step_near(least / factor);
    let shown = |value: f64| (value - offset) / factor;
    let (from, to) = surface::rounded((shown(low), shown(high)), step);
    (from * factor + offset, to * factor + offset)
}

// The error when two quantities do not have the same unit
fn same_unit(a: &Quantity, b: &Quantity, verb: &'static str) -> Result<(), Fault> {
    if a.dims == b.dims || a.is_nothing() || b.is_nothing() {
        return Ok(());
    }

    Err(Fault::Units {
        left: a.unit_words(),
        right: b.unit_words(),
        verb,
    })
}

/// is_prime
///
/// Args:    n: a whole number
/// Returns: whether it is prime; Miller and Rabin's test with the bases that make it exact below 2^64
pub fn is_prime(n: u64) -> bool {
    const BASES: [u64; 12] = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];

    if n < 2 {
        return false;
    }

    for base in BASES {
        if n.is_multiple_of(base) {
            return n == base;
        }
    }

    let times = |a: u64, b: u64| ((u128::from(a) * u128::from(b)) % u128::from(n)) as u64;
    let power = |mut base: u64, mut exponent: u64| {
        let mut result = 1;

        while exponent > 0 {
            if exponent & 1 == 1 {
                result = times(result, base);
            }

            base = times(base, base);
            exponent >>= 1;
        }

        result
    };
    let odd = (n - 1) >> (n - 1).trailing_zeros();
    let twos = (n - 1).trailing_zeros();

    BASES.iter().all(|&base| {
        let mut x = power(base, odd);

        if x == 1 || x == n - 1 {
            return true;
        }

        for _ in 1..twos {
            x = times(x, x);

            if x == n - 1 {
                return true;
            }
        }

        false
    })
}
