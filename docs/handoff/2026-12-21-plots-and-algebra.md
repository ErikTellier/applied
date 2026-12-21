# Handoff, 2026-12-21: plots, statistics and algebra, after step 1

This note says where the work on `docs/specs/plots-and-algebra.md` stands and how to pick it up on
another computer, in a new Claude Code session. Claude's memory is kept per computer, so what the
session learned and what the user decided are written here.

## Where it stands

- **The plan after 1.0 (decided 2026-12-21):** four subjects, all to be done. Two are tracks, done one
  after the other: **formulas** (plots, statistics, exact maths, Wolfram Alpha and Desmos as models),
  then **2D CAD** (geometry and drawings with dimensions and notations), built on the formulas, since a
  CAD dimension is a variable. Two are criteria held at every step: **the engine** (improved when a
  feature measures a need, not blindly) and **simplicity** (each spec has a criterion "a beginner does
  it without help").
- **The spec** `docs/specs/plots-and-algebra.md` was approved on 2026-12-21, with the recommended
  answer to each of its open questions. It has nine steps.
- **Step 1, lists and functions:** built, merged into `dev` (`1103b76`, from
  `feature/plots-step1-lists-functions`). Its "As built" in the spec says what differs.
- **Branch `dev`:** pushed once the e2e suite is green again (next section). Nothing is merged into
  `main`.

## The e2e suite was unstable

- On 2026-12-21, `pnpm test:e2e` failed 19 to 25 tests on `dev`, the set changing between runs, before
  and after step 1's merge. Mostly steps checked after a reload or on a second page, and pixel colours.
  A first run under load failed 125 in 49 min.
- A fix runs on `fix/e2e-unstable` (stand-2). Look at `git log dev` and that branch: if it is merged,
  the suite is green and `dev` is pushed; if not, that is the first thing to finish, since the pre-push
  hook runs `pnpm check:full` for `dev` and refuses the push while it fails.

## The design

- **"Éditeur de formules — propositions"**, a Claude Design canvas:
  https://claude.ai/artifact/JRhrBpFYvaGNyCD45sZSej. Four proposals for the formula editor:
  - A · Excel line, enriched (the line of today, with a bar of shapes);
  - B · Type inside the formula (Wolfram Alpha's math input: `/` makes a fraction, Tab goes from box to box,
    a palette in tabs);
  - C · Find it by its name (a word typed finds the shapes, drawn with an example);
  - D · The answer offers the next step (Plot, Derive, Integrate… under a result, each a new block).
- **Chosen: B + C + D**, A's line kept as "Show as text". It is in the spec, items 34 to 39 and step 2.
  It settles question 1 of `formulas-for-people.md`: the formula is typed inside its drawing.
- **Still to draw:** the plots' look (axes, grid, legend, the entered plot, the sliders), before step 3
  (the spec's question 8).

## What remains, in order

1. **The e2e fix**, then push `dev` (above).
2. **Step 2, the editor:** typing inside the formula, the palette, the shapes found by their name, the
   next steps under a result (items 34 to 39). Also the proposals for step 1's new summaries (`stdev`,
   `quantile`, …), left to this step.
3. **Design of the plots** on the canvas above, then **step 3, plots of curves**: `plot` of one letter,
   sampled by the server, drawn by PixiJS, axes with units, sliders, entering a plot, preview and
   thumbnails. New bench scenarios `plots-pan` and `plot-slider`.
4. **Step 4, statistics drawn:** points, scatter, bars, histogram, box plot, pie, fits, laws of chance.
5. **Step 5, parametric, polar, implicit, regions,** and the marks (roots, extrema).
6. **Step 6, exact maths:** our own CAS in Rust (`crates/applied-formulas/src/exact/`), exact numbers,
   simplify, derive, integrate, limit, series, solve.
7. **Step 7, 3D and tests of hypotheses.**
8. **Step 8, tables' columns:** needs the database spec first (a type is a table, a brick is a row),
   not written yet.
9. **Step 9, complex numbers.** Matrices and linear algebra get a spec of their own, which the CAD
   will use too.
10. **Then the 2D CAD track:** its spec, on top of the formulas.

Known gaps of step 1 (in its "As built"): a function made inside a sum cannot read that sum's letter;
the display of `f(x)` after its last fix was not seen in the app; no bench was run for it.

## How the work is done (decisions the user made)

- **Specs first:** a spec is shown and approved before it is built. Scope choices are asked one at a
  time, with a recommended answer.
- **The conversation delegates** (`.claude/skills/conduct/SKILL.md`): builders in the warm stands
  (`pnpm stands`, `pnpm stands take <stand> <branch>`), the conversation checks the proof.
- **Cut the steps small.** Step 1 went to one builder whole and took about 1 h 40; the user found it
  far too long. A step of the spec is cut into pieces of well under an hour, by files, run side by side
  on the stands when they do not touch the same files (at most three builders, one e2e run at a time).
- **Merge into `dev` on the user's word,** push only when asked, never `main` unless releasing.

## This PC's traps

- **The company network** makes Cargo fail on crates.io: `CRYPT_E_NO_REVOCATION_CHECK`. A build that
  needs new crates runs with `CARGO_HTTP_CHECK_REVOKE=false`, and only with the user's OK. Crates
  already cached build offline.
- **`target/` grows without end:** on 2026-12-21 it was 62 GB, 58 of them `target/debug` (665 old
  builds of the server). `cargo clean --profile dev` frees them; the next check rebuilds in a few
  minutes. Worth running every few weeks.
- **The desktop app** (`pnpm desktop:build`, then `target/release/applied.exe`) opens the user's real
  board; a hook refuses to start it from Claude. The user starts it, or it runs with
  `APPLIED_BOARD=<a file of its own>`.
- **Heavy runs share the CPU:** an e2e run beside a builder's app or another suite fails tests for
  load alone. One e2e run at a time.
