# Handoff, 2026-12-22: plots, statistics and algebra, after step 6

This note says where the work on `docs/specs/plots-and-algebra.md` stands and how to pick it up on
another computer, in a new Claude Code session. It follows
[2026-12-21-plots-and-algebra.md](2026-12-21-plots-and-algebra.md), whose plan, decisions and traps
still hold.

## Where it stands

- **Steps 1 to 6 of nine are built** and merged into `dev`, from `feature/formula-editor-inside`:
  lists and functions; the editor (typed inside its drawing, palette, search, next steps); plots with
  sliders, entered to zoom and read; statistics drawn, fits and laws of chance; paths, polar curves,
  equations and regions; exact maths. Each has its "As built" in the spec, which says what differs.
- **`main` is untouched:** no release was made since `v0.3.0`.
- **The design** is linked at the head of the spec.

## Step 6 in short

- The exact engine is `crates/applied-formulas/src/exact/`, and `src/algebra.rs` is its bridge with the
  formulas. Known answers are in `crates/applied-formulas/tests/algebra.rs`, typed as a person types
  them: a wrong answer found in the app is first added there.
- A calculation is bounded by steps (its "fuel"), not by time. Building an expression outside a budget
  gives 1: wrap it in `here` or `within` (`exact/tree.rs`).
- Migration `20270226000000_exact_forms.sql` adds how a line shows its result (both, exact, decimal). A
  board opened by this version is not read by an older one.

## Known gaps

- `assume(x > 0)` for a whole page (item 32) is not built: `simplify(sqrt(x^2); x > 0)` says it.
- Algebra refuses numbers with a unit, and lists.
- An integral that keeps other letters is not checked by numbers.
- An endless sum such as `sum(1/k; k = 1..infinity)` says "No closed form found for this sum", not that it
  grows without end.
- The marks of equations, paths and polar curves keep their figures: only those of curves are exact.
- Item 7's switch does nothing on a plot, item 9's options (`colour = red`) are not built, and item
  18's functions (`sort`, `unique`, `filter`, `map`) are in no step: to be placed.
- An equation that only touches zero without crossing it is not drawn.

## What remains, in order

1. **Step 7, 3D and tests of hypotheses.** `plot3d` needs its look designed first, as step 3 did.
2. **Step 8, tables' columns:** needs the database spec first, not written yet.
3. **Step 9, complex numbers.** Matrices get a spec of their own, which the CAD will use too.
4. **Then the 2D CAD track:** its spec, on top of the formulas.

## On another computer

- `git switch dev`, `git pull`, `pnpm install`, `pnpm bootstrap`, then `pnpm dev`.
- Step 6 brings new crates (`num-bigint`, `num-rational`, `num-integer`, `num-traits`). On the company
  network Cargo may refuse to download them: see the earlier note's traps.
- **Keep the PC awake** during an e2e run or a push of `dev`, whose hook runs the whole suite: a sleep
  freezes the browser, and the tests under way fail.
- One heavy run at a time: a suite beside another fails tests for load alone.
