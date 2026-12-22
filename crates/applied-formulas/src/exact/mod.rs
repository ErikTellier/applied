// The exact maths (docs/specs/plots-and-algebra.md, "Algebra"): tree.rs builds expressions, poly.rs divides, factors and
// simplifies them, calculus.rs derives, integrates and adds them up, limit.rs says where they go, solve.rs finds where
// they are zero. Nothing here knows of formulas: algebra.rs, beside, goes from one to the other.

pub mod calculus;
pub mod complex;
pub mod limit;
pub mod poly;
pub mod solve;
pub mod tree;

#[cfg(test)]
mod tests;
