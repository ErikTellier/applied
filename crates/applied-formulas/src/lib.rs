// The formulas' engine (docs/specs/formulas.md, step 1). A line has a name, and a value or a formula that
// reads other lines by their names. The engine reads a formula (parse.rs over lex.rs; typed.rs, what a person types), carries the units
// (unit.rs), calculates (eval.rs), orders the lines and finds their loops (sheet.rs), and says each error
// in words (fault.rs). A formula is kept with the ids of what it reads, "{12} * 3", so that a name changed
// breaks nothing; names.rs goes from one spelling to the other.
//
// It is pure: no file, no network, no clock, and every calculation has a budget. A formula typed by
// anyone can neither hang the server nor reach past its own numbers.

pub mod algebra;
pub mod charts;
pub mod complex;
pub mod doubt;
pub mod eval;
pub mod exact;
pub mod fault;
pub mod find;
mod font;
pub mod hypothesis;
pub mod ids;
mod interval;
pub mod laws;
pub mod layout;
pub mod lex;
pub mod names;
mod orders;
mod paper;
pub mod parse;
pub mod plot;
pub mod sheet;
pub mod surface;
mod traces;
pub mod typed;
pub mod unit;
pub mod value;

pub use complex::Complex;
pub use doubt::{Doubt, Verdict, doubt};
pub use fault::Fault;
pub use find::{Search, find, nearest_part};
pub use ids::{IdMap, IdSet};
pub use names::{Entry, Names, Place, Titled, bind, bind_some, bind_typed, show, unknown};
pub use parse::{Formula, Group, Spelling};
pub use sheet::{Given, Line, Outcome, Sheet};
pub use unit::Unit;
pub use value::{Known, Quantity, Shown, Test, Value};
