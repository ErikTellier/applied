# Plots, statistics and algebra: a rectangle that draws its formula

- **Status:** Approved on 2026-12-21. Steps 1 to 6 built on 2026-12-22, steps 7 and 9 by 2026-12-23; step 8 waits for the
  database.
- **Depends on:** the formulas (`formulas.md`) and their setting as maths (`formulas-for-people.md`), the
  variables pages (`variables-pages.md`). All built. Step 8 depends on the database (a type is a table, a brick
  is a row), whose spec is not written yet.
- **Place in the plan:** the first of the three tracks chosen on 2026-12-21: formulas, then 2D CAD built on
  them, with simplicity and the engine held as criteria of every step.
- **Design:** the formula editor, https://claude.ai/artifact/JRhrBpFYvaGNyCD45sZSej: proposals B (typed inside
  the formula), C (found by its name) and D (the answer offers the next step), chosen together on 2026-12-21;
  A's line stays as the formula's text. The plots' look was drawn on
  2026-12-22 in three styles, https://claude.ai/artifact/KXDZNsa39Uv6sGN1aZqVWd: C, the squared paper, was chosen
  the same day (item 15b). The surfaces were drawn in three styles, https://claude.ai/artifact/NWPFuyiPNg4QC8eqoQXhnH:
  A, the folded paper, was chosen on 2026-12-23 (item 15c).

## Objective

The formulas calculate numbers and tests. They stop where a scientist, a teacher or an engineer starts
needing them: a curve, a cloud of measures, a mean with its spread, a derivative, an equation solved for `x`.
For those, people leave the board for a calculator, a spreadsheet's chart, Desmos or Wolfram Alpha, then paste
a picture back, which is dead the moment it is pasted.

Here **a formula may give a picture.** `= plot(sin(x), x = 0..2pi)` typed in a rectangle turns the rectangle
into the curve, at its size, live: change what it reads and the curve follows. The same holds for a list of
measures and its histogram, a regression through points, a surface turned with the mouse, and an exact
answer: `derive(x^2 sin(x))` gives `2x sin(x) + x² cos(x)`, set as on paper.

The aim is to go far: a Wolfram-like engine of exact maths and a Desmos-like plotter, both made of the
board's own blocks, names and units, and drawn by the board's own engine so that they zoom, print in the
previews and stay fluid among a million bricks.

## Use cases

1. **A curve in a rectangle:** a teacher draws a rectangle, types `= plot(a sin(b x), x = -pi..pi)`. The
   rectangle shows the curve with its axes. `a` and `b` are not known, so two lines are made with sliders;
   moving them moves the curve live.
2. **Two functions and their meeting:** `f(x) = x^2 - 2` and `g(x) = 1 - x` are lines. `= plot(f, g, x = -3..3)`
   draws both, each in its colour, with a legend. `= solve(f(x) = g(x), x)` answers `x = (-1 ± √13) / 2`, and
   `= plot(f, g, points(solve(f(x) = g(x), x)))` marks the two points.
3. **Measures and their spread:** a block "Times" holds `[12.1 s, 11.8 s, 12.6 s, 13.0 s, 12.2 s]`.
   `= mean(Times)` is 12.34 s, `= stdev(Times)` 0.47 s, `= histogram(Times)` draws the bars and
   `= boxplot(Times)` the box.
4. **Points pointed on the board:** forty blocks of a factory each hold a throughput. Typing `= mean(` then
   pressing the blocks one by one, or a frame that holds them, gives `mean([Press 1, Press 2, …])` or
   `mean(values(Line A))`.
5. **A regression:** two lists `Load` and `Stretch` give `= scatter(Load, Stretch, fit = linear)`, the cloud,
   its line, its equation and its R². `= linfit(Load, Stretch)` gives the line as a function, which is used
   elsewhere: `= linfit(Load, Stretch)(500 N)`.
6. **A spiral, a heart, a circle:** `= plot((cos(t), sin(t)) * t, t = 0..6pi)`, `= polar(1 - sin(θ))`,
   `= plot(x^2 + y^2 = 4)`, and `= plot(y < x^2, shade)` for a region.
7. **A surface:** `= plot3d(sin(x) cos(y), x = -pi..pi, y = -pi..pi)` draws the surface in its rectangle;
   dragging inside it turns it.
8. **Exact answers:** `= simplify((x^2 - 1)/(x - 1))` is `x + 1`, `= integrate(x e^x, x)` is `(x - 1) eˣ`,
   `= integrate(1/(1 + x^2), x = 0..1)` is `π/4` and `≈ 0.785`, `= limit(sin(x)/x, x -> 0)` is 1,
   `= series(cos(x), x, 6)` is `1 - x²/2 + x⁴/24`, `= factor(x^3 - 8)` is `(x - 2)(x² + 2x + 4)`.
9. **A function used twice:** "Drag" is `F(v) = 0.5 rho Cd A v^2`. `= F(30 m/s)` is a force, and
   `= plot(F, v = 0..40 m/s)` draws it with its axes in m/s and N.
10. **A table read by its columns** (step 8): the type "Machine" has a column `speed`. `= mean(Machine.speed)`,
    `= bars(Machine.name, Machine.speed)`, `= count(Machine where speed > 100)`.
11. **An agent** writes `plot` and `solve` formulas through its tools, reads back the exact answers, the
    numbers of a plot (its range, its curves' extrema) and the errors.

## Key functionality

### What a value may be

1. **A value is now one of:** a number (with its unit), a test, a **list**, a **function**, an **exact
   expression** or a **plot**. Each is shown in its block in its own way: a list as `[12.1, 11.8, … 5 values] s`,
   a function as its formula set, an expression set as on paper, a plot as its picture.
2. **A list** is written `[a, b, c]`, or made by a range: `1..10`, `0..1 step 0.1`, or
   `[k^2, k = 1..10]`, as the ranges of `formulas.md` (item 10) are. A list has one unit for all its items;
   `[1 m, 2 s]` is refused in words. **What follows a list is read by the rule of a single number**
   (`formulas-for-people.md`, items 21 and 27; decided on 2026-12-23): `[100; 200] N` is in newtons as `100 N` is, even when
   a line is named N, and to multiply by that line is written `[100; 200] * N`; `[1; 2] m/s`, `[10; 20] °C`
   and `[10; 20] %` are read too. A list may hold tests (`[true, false]`), not lists of lists (matrices are item 54).
3. **Operations go item by item:** `Times * 2`, `Load / Area`, `sin(Angles)`. Two lists of different
   lengths say so: "Load has 12 values and Area 11". `Times[1]` is the first item, `Times[-1]` the last,
   `Times[2..4]` a slice. Counting starts at 1, as on paper and in Excel.
4. **A function** is a line written `f(x) = …`, with one or more letters between brackets. Its letters are
   its own: `x` in `f` does not read a line `x` of the page. It is called `f(2)`, `f(Times)` (item by item), or
   handed whole: `plot(f)`, `derive(f)`. `f'` and `f''` are its derivatives. A function without a name is
   written `x -> x^2`.
5. **A function remembers its units:** `F(v) = 0.5 rho Cd A v^2` called with m/s gives newtons. Called with a
   plain number, it calculates without units, as `formulas-for-people.md` does (item 28).

### Plots

6. **A block whose result is a plot shows it,** filling the block below its title. Typed in a rectangle, an
   ellipse or a note, the shape keeps its outline and fill; the plot is drawn inside. Its size is the
   block's: resizing the block redraws the plot at the new size, never stretched.
7. **The formula is hidden by default** on a plot, as a chart rarely wants its code shown; the inspector's
   switch of `formulas-for-people.md` (item 34) shows it above.
8. **What is drawn, by function:**
   - `plot(f, g, …, x = a..b)`: curves of one letter; `plot((x(t), y(t)), t = a..b)`: parametric;
     `plot(x^2 + y^2 = 4)`: implicit; `plot(y < x^2)`: a region;
   - `polar(r(θ), θ = a..b)`;
   - `points(list of pairs)` and `points(xs, ys)`; `line(xs, ys)`;
   - `scatter(xs, ys, fit = linear | poly(n) | exp | log | power)`;
   - `bars(labels, values)`, `histogram(values, bins)`, `boxplot(list, list, …)`, `pie(labels, values)`;
   - `plot3d(f(x, y), x = a..b, y = c..d)` and `plot3d((x(u,v), y(u,v), z(u,v)), u = …, v = …)`.
9. **Pieces add up:** `plot(f, points(Data), line(Fit))` lays them on the same axes. A piece's options are
   written after it: `plot(f, colour = red, dashed)`. The colours come from the page's palette, in this order: blue, orange,
   green, violet; each curve also bears its name, as colour alone is not told by everyone.
10. **The range may be left out:** `plot(sin(x))` chooses one (`-10..10`, or what fits the curve's features:
    roots, extrema, poles), and says so in the axis.
11. **Axes know their units:** a curve of `F(v)` over `v = 0..40 m/s` has its axes titled "v (m/s)" and
    "F (N)". Two pieces whose units differ on an axis are refused, as volts less ohms are.
12. **Features are found and marked when asked:** `plot(f, roots, extrema, intersections)` marks them; a
    press on a mark shows its exact value when the algebra knows it (`x = √2`), else its number.
13. **Unknown letters become sliders:** as in `formulas-for-people.md` (item "Letters not known yet"), the
    letters a plot reads and nobody gives are made as lines at once, each with a slider. Moving a slider
    redraws the plot live, at the frame's rate.
14. **Inside a plot,** at rest the plot is a block like any other: pressed, it is selected; dragged, it moves.
    A double click enters it, as a double click enters a text: the wheel then zooms its axes, a drag pans
    them, hovering a curve reads its value under the pointer, and Escape leaves. The range shown is kept with
    the block. "Reset the view" gives back the formula's range. A 3D plot entered turns under a drag.
15. **A plot zoomed out** follows the board's rule for texts: drawn sharply near, simplified further (fewer
    points, no labels), a tile of colour in the preview, never blank.

    **15b. The look: squared paper.** The same for every plot, whatever it holds:
    - the squares fill the block to its edge, under its outline: a line at each number, lighter ones between;
    - the axes cross at zero, in ink, or stand at the first value when zero is out of the range, with their numbers
      along them; the axes' titles are written only when they have a unit or a name;
    - curves are thick (2.75 px) and run to the block's edge, their names beside them, set as in a formula;
    - bars are filled with the first colour, lightly see-through; a mean or a limit is a dashed line in ink with its
      name and value; a mark is a dot ringed in white with its value;
    - a surface keeps its floor without squares, coloured from light to dark blue by its height;
    - made smaller, a plot loses its numbers first, then its squares, and its curve last.

    **15c. The look of a surface: folded paper.** The squared paper follows the surface:
    - a line at each number of x and of y, a lighter one between; under a dull light, coloured by height. What
      is hidden stays hidden, and the underside is greyed;
    - the floor is bare; the axes, in ink, follow its two near edges and one upright, with their numbers and, as in 2D,
      their titles and units;
    - **the height fills the block** for z = f(x, y), whose units often differ; a parametric surface keeps
      one scale on its three axes, so that a circle stays round, and its lines follow u and v;
    - **no perspective:** two equal lengths stay equal, as on paper;
    - **entered** (a double click), a ring lies on the floor with its two arrows, and a drag turns the surface: all
      the way around, z always upright, from the level of the floor to the view from above, never from below. The arrow
      keys turn it too. "Reset the view" shows only once it is turned or its range changed;
    - **the wheel** changes the range of x and y, as in 2D, and the surface is calculated again; it never magnifies the picture;
    - **under the pointer,** two cuts in ink, the curve along x and the curve along y, and the values read;
    - **a second surface** takes the palette's orange, from light to dark, then green and violet; each bears its name.
      Where two surfaces z = f(x, y) meet is a line in ink;
    - made smaller, it loses its numbers first, then its squares, and its blue shape last.

### Statistics

16. **Summaries:** `count sum mean median mode min max range var stdev quantile(list, p) iqr`,
    `weighted mean(values, weights)`. `var` and `stdev` are the sample's (n − 1); `pvar` and `pstdev` the
    population's. Each keeps the list's unit (var's is squared).
17. **Two lists:** `cov corr` (Pearson), `spearman`, `linfit polyfit(xs, ys, n) expfit logfit powerfit`,
    each fit giving a function and, beside it, its R² read as `R2(fit)`.
18. **Ordering and choosing:** `sort`, `reverse`, `unique`, `filter(list, test)` (`filter(Times, t -> t < 12 s)`),
    `map(list, function)`, `cumsum`, `diff`, `zip`.
19. **Laws of chance:** `normal(μ, σ)`, `binomial(n, p)`, `poisson(λ)`, `uniform(a, b)`, `exponential(λ)`,
    `student(ν)`, `chi2(ν)`. Each has `pdf`, `cdf` and `inverse`: `cdf(normal(0, 1), 1.96)` is 0.975. A law is a
    value: `plot(pdf(normal(0, 1)))` draws its bell.
20. **Tests of hypotheses** (step 7): `ttest(a, b)`, `ttest(a, μ)`, `chi2test(observed, expected)`,
    `ztest`, each answering its statistic, its p-value and a sentence: "The means differ (p = 0.003)".
21. **Chance drawn:** `sample(normal(0, 1), 100)` draws 100 values. Its seed is kept with the line, so the
    board shows the same values each time it opens, and "Draw again" gives new ones.

### Data from the board

22. **A list in a formula** is typed: `[12.1, 11.8, 12.6] s`.
23. **A list of blocks:** while typing inside `[ ]`, each press on a block adds its name, as one press does
    today. Pressing a frame or a group writes `values(Line A)`: the numbers of the blocks it holds, in their
    order on the board (top to bottom, left to right), and it follows when one is added or removed.
24. **A list kept on a variables page** is one line whose value is a list; its row shows the first values,
    the count and a small spark line. A double click opens it as a column to edit, one value a row; pasting
    a column of numbers copied from a spreadsheet fills it (it is a paste of numbers, not an import of a file).
25. **A table's column** (step 8): `Machine.speed` is the list of the speeds of the bricks of the type
    Machine. `where` filters rows (`Machine where speed > 100`), `by` groups them
    (`mean(Machine.speed by Machine.kind)` gives one mean per kind, drawn as bars by `bars`).

### Algebra

26. **Exact numbers:** a formula without decimals is calculated exactly. `1/3 + 1/6` is `1/2`, `sqrt(8)` is
    `2√2`, `sin(pi/4)` is `√2/2`. The block shows the exact form and its value: `2√2 ≈ 2.828`. A decimal typed
    makes the result a decimal, as on a calculator. The inspector chooses "Exact", "Decimal" or both.
27. **Letters stay letters:** in an algebra function, a letter that no line gives is a symbol. It is not
    made as a line, unlike item 13, since `solve(x^2 = 2, x)` is about `x` itself.
28. **The functions:** `simplify expand factor collect(expr, x) together apart` (partial fractions),
    `numerator denominator`, `substitute(expr, x = 2)`.
29. **Calculus:** `derive(expr, x)` and `derive(expr, x, n)`, `integrate(expr, x)` and
    `integrate(expr, x = a..b)`, `limit(expr, x -> a)` with `a+` and `a-` and `∞`, `series(expr, x, n)`
    around 0 or `x = a`, `sum(expr, k = 1..∞)` when it has a closed form. The written signs of
    `formulas-for-people.md` (item 33) now calculate: `d/dx (x^2)` is `2x`, `∫ x dx` is `x²/2`, and `lim`
    likewise.
30. **Equations:** `solve(equation, x)` gives every solution it can find exactly: polynomials up to degree 4,
    rational, with roots, with trig (`sin(x) = 1/2` gives `x = π/6 + 2kπ, x = 5π/6 + 2kπ`), exp and log.
    `solve([eq1, eq2], [x, y])` for systems, linear ones always. `nsolve` finds numbers when no exact form
    exists, and says so. Inequalities: `solve(x^2 < 4, x)` is `-2 < x < 2`.
31. **When the engine cannot,** it says so in words and gives what it has: "No closed form found. ≈ 0.6931
    (calculated)". It never answers wrong to answer something.
32. **Assumptions:** `assume(x > 0)` on a page lets `sqrt(x^2)` become `x`. Without it, `|x|`.
33. **Complex numbers** (step 9): `i`, `sqrt(-1)`, `abs arg conj re im`, `solve(x^2 = -1, x)` gives `±i`.
    Without step 9, it says "No real solution".

### The editor

Chosen on 2026-12-21 from the canvas's four proposals: B, C and D together. It settles question 1 of
`formulas-for-people.md` (type on a line, or inside the formula set): inside.

34. **Typed inside the formula** (B): the formula set is the field. A key makes a shape around what is
    before the caret or after it: `/` a fraction, `^` a power, `_` an index, `sqrt` a root, `int` an
    integral, `sum` a sum, `lim` a limit, `(` brackets as tall as they need. A shape's holes are small
    empty boxes; Tab and Shift+Tab go from one to the next, the arrows move the caret through the drawing,
    and the box being filled is outlined in blue. A formula with an empty box calculates nothing and says
    "Waiting for one box".
35. **A palette above the field,** in tabs: Basics, Calculus, Statistics, Plots, Matrices, Greek. Each tile is
    the shape drawn; a press puts it at the caret, its first box ready. The palette folds to one line when
    not wanted, and remembers it.
36. **Found by its name** (C): a word typed that is no name of the page lists the shapes that answer it, drawn,
    with a sentence and an example (`area` gives the integral between bounds and the plot with its area
    shaded). The list is the names' list of `formulas.md` (item 20), with the shapes after the names.
    Each shape has its words in English and French. The words find a shape: nothing is read from a
    sentence, and Escape keeps the words as text.
37. **The answer offers the next step** (D): under a result, buttons for what can be done with it, chosen by
    its kind: a function gives Plot, Derive, Integrate, Roots, Series, Table of values; a list gives Mean,
    Histogram, Box plot, Sort; an equation Solve; an expression Simplify, Expand, Factor. A press makes a
    new block beside it, joined by an arrow, that reads the first by its name (`= derive(f, x)`).
38. **The text of a formula** (A's line) is still there: "Show as text" in the inspector, Ctrl+Shift+E, and the
    copy and paste of `formulas-for-people.md` (item 38). Typed there, the drawing follows as today.
39. **A reader and the keyboard:** each box is reached by Tab and said in words ("numerator of the fraction,
    empty"), as item 40 of `formulas-for-people.md` asks.

### Errors and limits

40. **Errors are in words, on the block,** as in `formulas.md` (item 39): "Times has 5 values and Weights 4",
    "x is a function's letter here; to plot over it, write x = a..b", "No closed form found".
41. **Budgets:** an algebra step and a plot have their own budgets, as a line has its steps. A plot sampled
    past its budget draws what it has and says "Simplified: too many points". An algebra step past its budget
    says "Too long to calculate exactly" and gives the number.
42. **Nothing is ever guessed:** a fit with fewer points than its parameters, a histogram of three values, a
    `ttest` of one value, say why they refuse.

### The two modes

Simplified shows the plots and the answers, and takes `= plot(...)` typed. The sliders' bounds, the plot's
options in the inspector and the assumptions are set in Advanced. What was set there shows in both.

### For the agents

43. `set_variables`, `edit_whiteboard` and `draw_diagram` take the new formulas as they take any.
44. `read_variables` gives a list's first values and count, an expression in its typed form and set as text,
    a plot as a summary: its pieces, its range, each curve's roots and extrema found, never its points.
45. A tool `calculate` answers a formula without writing anything, for an agent that checks an answer.

## Technical requirements and design

### One engine, still on the server

- **The engine grows in `crates/applied-formulas`.** `value.rs`'s `Value` gains `List`, `Function`,
  `Expr` (exact), `Law` and `Plot`. A list is a column of `f64` with one `Dims`, never a vector of values.
- **Exact maths is a module of its own** (`crates/applied-formulas/src/exact/`): rationals of big integers,
  roots kept as roots, expressions as trees with sorted children so that equal trees are equal, simplified
  by rules applied until nothing changes. Derivation is by rules; integration by a table, substitution, parts,
  partial fractions and the cases of Risch's method that cover rational and elementary functions met in a
  first year of university. Solving: factors, then the formulas up to degree 4, then patterns of trig, exp
  and log. Written in Rust, by us (open question 1); `num-bigint` (MIT) for the big integers.
- **The server samples, the page draws.** A plot's value is its pieces as typed arrays: each curve a column
  of `f32` pairs in the plot's own coordinates, split where it breaks (poles, gaps), sampled adaptively:
  more points where it bends, about two per pixel of the block's width at its current size, capped. Implicit
  curves by marching squares on a grid refined near the curve. A surface is a grid of heights and its normals.
- **The page never calculates a plot.** It draws what the server sent. A slider moved sends trials, as
  `POST /v1/variables/trial` does today, answered with the new points; the page keeps showing the last ones
  until they come, so nothing flickers. A plot entered and zoomed asks for its new range the same way.
- **Sending:** a plot's points go with its brick in the chunk, compressed, as the formula's layout does
  (`formulas-for-people.md`, "Formulas set"). They are sent again only when they change.

### The editor

- **The formula's tree is the field's model.** The page keeps the tree of the formula being typed (shapes and
  their boxes, the caret as a path in it) and turns each key into a change of the tree, then of its text. The
  text goes to the server as today; the layout comes back with the trial that answers the key
  (`formulas-for-people.md`, "Formulas set"), so one layout is still drawn everywhere.
- **Between a key and the answer,** the page shows the boxes it already has, so typing never waits on the
  network; a key typed before the answer is applied to the answer when it comes.
- **The shapes and their words** are one table shared by the palette, the search by name and the agents'
  help, kept with the engine's list of functions so that none is offered that the engine does not know.
- **The next steps** are chosen by the server from the result's kind, and come with it.

### Drawing

- **Plots are drawn by the board's engine,** in PixiJS, not by a chart library: a library draws in HTML or
  its own canvas, which would vanish when zoomed out to the GPU's texts, miss the previews, and stack above
  the bricks. The same three painters as the formulas set: HTML for the axes' texts near, the GPU's letters
  further, the server's thumbnails.
- **Curves** are lines of the board's line renderer, one mesh per plot, built once per new set of points.
  Bars, boxes and regions are meshes of triangles. Nothing is built per frame; a frame that moves the view
  only moves a transform.
- **3D:** one mesh per surface, drawn with a shader of its own (light, a colour by height) into a texture of
  the block's size, with a depth buffer of its own, then drawn as an image among the bricks. It is drawn
  again only when the surface or its turn changes. The board's WebGL 2 context draws it; no second canvas.
- **The preview tiles** draw a plot as the server's thumbnail does.

### Storing

- A plot keeps its view (the range entered, a 3D turn) in the brick's formula record, beside the formula.
- A list on a variables page is kept as its line's value, encoded as the bytes of its column.
- A drawn sample keeps its seed with its line.
- Plots' points are not stored: they are calculated again when the board opens, and kept in memory.

### Performance, to be measured

- A plot of one curve answered in under 20 ms at 800 px, a slider's move redrawn at the frame's rate.
- A board of 1 000 plots pans and zooms at the bench's figures (16.7 ms median frame, under 1 % dropped).
- 100 000 bricks and 200 plots open in the time the bench gives a board of 100 000 bricks, plus 10 %.
- Bytes: a plot's chunk under 16 kB compressed for one curve at its usual size.
- New bench scenarios: `plots-pan` (1 000 plots), `plot-slider` (one slider dragged for 5 s).

## Steps

Each step is merged on its own, with its tests, its gallery sheet and its figures.

1. **Lists and functions:** the new values, ranges, item by item operations, `f(x) = …`, `x -> …`, `f'`
   (numeric until step 6), the summaries of item 16, lists on a variables page and from blocks (items 22 to 24).
2. **The editor:** typing inside the formula, the palette, the shapes found by their name, the next steps
   under a result (items 34 to 39), on the formulas that exist and on step 1's.
3. **Plots of curves:** `plot` of one letter, sampled by the server, drawn by PixiJS; axes with units; the
   sliders; entering a plot; the preview and the thumbnails.
4. **Statistics drawn:** `points scatter line bars histogram boxplot pie`, the fits, the laws of chance and
   their `pdf cdf inverse`, `sample`.
5. **Parametric, polar, implicit, regions,** and the marks of item 12 (numeric until step 6).
6. **Exact maths:** exact numbers, the algebra and calculus functions, `solve`, the written signs that now
   calculate, assumptions; the marks of plots made exact.
7. **3D and tests of hypotheses.**
8. **Tables' columns,** once the database is built: `Type.column`, `where`, `by`.
9. **Complex numbers and matrices** (open question 6).

## Tests and benchmark

- The engine: each function by its rules and its refusals; exact answers checked against a table of known
  ones (derivatives, integrals checked by deriving the answer back, solutions by substituting them); a
  thousand random expressions simplified then checked equal in value at random points; stats checked against
  reference values to 1e-12.
- The server: a plot's points for known curves (a circle's points on the circle, a pole split), its budget.
- e2e: typing `= plot(...)` in a rectangle shows the curve; a slider moves it; a double click enters it and the
  wheel zooms its axes; the plot survives zooming out and shows in the preview.
- Gallery: a sheet "Plots and algebra", one sample per kind of plot and per family of functions.
- Bench: `plots-pan`, `plot-slider`, and the existing scenarios held to their baseline.

## Acceptance criteria

1. Every use case above works as written, in the app, on the gallery's sheet.
2. Typing `= plot(sin(x))` in a rectangle shows the curve in under a second, with nothing else to set.
3. A beginner given the board and the sentence "draw the curve of x squared" does it without help (the
   simplicity criterion of the plan).
4. No answer is wrong: an exact answer checks back (a derivative of the integral, a solution substituted);
   when the engine cannot, it says so.
5. The bench's figures hold, with the new scenarios at the figures of "Performance".

## Out of scope

- **Words instead of formulas,** as Wolfram Alpha reads "plot sin x from 0 to 2 pi": refused on 2026-12-21.
  The list of functions and its proposals while typing guide instead.
- **Importing files** (CSV, Excel): still refused (2026-12-13). Pasting a column of numbers is a paste.
- **Animation over time** (a slider that plays by itself): the time simulation's spec.
- **Differential equations, Fourier transforms, number theory beyond `isprime`, proofs.**
- **A chart's every option** (logarithmic axes are in; secondary axes, annotations by hand on a plot are not).

## Open questions

Each has a recommended answer, taken unless the user says otherwise.

1. **Write the exact maths ourselves, or take an engine?** Symbolica is the strongest in Rust but needs a paid
   licence for a product. SymPy is in Python: 50 MB more in the desktop app and a second language on the
   server. Ours costs time, and covers what is met up to a first year of university. **Recommended:** ours,
   in Rust, with the checks of "Tests" to keep it honest.
2. **Does `plot` hide the formula by default?** **Recommended:** yes (item 7); the switch shows it.
3. **Sampled on the server, or the engine in the page too** (compiled to WebAssembly) so that a slider never
   waits for the network? On the desktop app the server is local, so a trial answers in a few ms.
   **Recommended:** the server alone, measured by `plot-slider`; WebAssembly only if it fails its figure.
4. **Exact by default?** `1/3` shows `1/3 ≈ 0.333`. Engineers may find it noisy. **Recommended:** exact when
   no decimal is typed, as item 26, with the inspector's choice.
5. **Counting from 1** in `Times[1]`? **Recommended:** yes, as on paper and in Excel.
6. **Complex numbers and matrices in this spec** (step 9), or a spec of their own? **Recommended:** step 9
   here for complex numbers, a spec of its own for matrices and linear algebra, which also serve the CAD.
7. **The sample standard deviation** (n − 1) as `stdev`, as Excel's `STDEV`? **Recommended:** yes.
8. **Design:** the plot's look, drawn before step 3. **Settled on 2026-12-22:** squared paper (item 15b).

## Validation

Approved by the user on 2026-12-21, with the recommended answers to the open questions and the editor
B + C + D. The surfaces' look, A, was chosen by the user on 2026-12-23, with the design's recommended answers.

## As built

### Step 1: lists and functions

Built as written, with these differences:

- **Storing a list (Technical requirements, "Storing"):** a list given on a variables page is kept as its
  line's formula, `[12.1, 11.8, 12.6] s`, not as the bytes of its column. This needs no new column and no new
  path through undo, copies, cases and the agents, which all carry formulas already. A formula that is numbers
  alone may be up to 2 000 000 characters (the 100 000 values of a list), every other formula stays at
  1 000. The `variable` table is rebuilt to allow it (`20270224000000_lists.sql`). A list of 2 000 values
  saves and calculates as one line (`tests/lists.rs`). If lists of 100 000 values grow common, the bytes of
  the column remain the way to go.
- **Shown values (item 1):** a list shows its first three values, then the count:
  `[12.1, 11.8, 12.6, … 5 values] s`. A list of four values or fewer shows them all.
- **A list in a list (item 2)** is spread in it: `[values(Line A), 12 s]` is one column. Lists of lists stay
  refused where they would make a matrix: a list made by `[f(k), k = …]` whose `f(k)` is a list.
- **Function letters (item 4):** in a formula typed, `name(…)` calls a line only when that line is a function
  (`f(x) = …` or `x -> …`). Otherwise the bracket still multiplies, as before (`k(2 + 1)` is `k * (2 + 1)`).
  A function's body reads the page's lines when it is made; its line follows them when they change.
  A function made inside a sum or a list (`sum(x -> …, k = 1..3)`) cannot read that sum's letter yet.
- **`f'` (item 4)** is calculated in numbers by central differences, up to `f''''`. Its unit is the
  function's over its letter's: `F'(30 m/s)` of a drag force is in kg/s.
- **`values(Frame)` (item 23):** a frame's numbers come in their order on the board, top to bottom then left
  to right (the bricks' `y`, then `x`). `sum(Frame)` and the others read them in the same order.
- **The column editor (item 24)** opens on a list of numbers alone, with its unit beside it. Ctrl+Enter or
  leaving it keeps it, Escape gives it up. A column pasted on a list's or a given value's cell of the grid
  fills it too. A calculated list (`Times * 2`) shows its result and its spark line, and is edited as a
  formula.
- **The agents (items 43 to 45):** `read_variables`, and the blocks of `read_whiteboard`, give `list:
{ count, values, tests }`, up to its first 200 values, and `function: { letters, order }`. The `calculate`
  tool answers `{ result | error, list?, function? }` and writes nothing.
- **Not in step 1:** the proposals of the editor for the new summaries (`stdev`, `quantile`, …). They are
  typed and read, but proposed only from step 2, the editor's step.

### Step 2: the editor, first piece (typed inside the formula)

Items 34, 38 and 39. The next steps are the fourth piece.

- **The line stays the model (item 34):** the field is still the line of text, unseen over the drawing, so the
  undo, the clipboard, the pointing at blocks and a formula typed in one go work as before. The caret, the
  selection and the box being filled are drawn from the places the server already gives for each part.
- **`/` and `^` take what is typed next,** not what follows the caret: `1/2 + 3` is one half plus three. A
  longer denominator is put in brackets, which close by themselves and are not drawn. On a selection, `/`,
  `^` and `(` take all of it.
- **Tab** goes to the next empty box, then out of the bracket, then to the unit or the next cell as before.
- **"Show as text" (item 38)** is a button in the field, beside the drawing, not in the inspector: it is where
  the eyes are. Ctrl+Shift+E does the same, and the choice is remembered on the computer.
- **An empty box is said by what it is** ("Denominator, empty") in the field's description (item 39).

### Step 2: the editor, second piece (the palette)

Item 35, over a block's field and under a variables page's one, where the lines above are often pointed at.

- **Tabs:** Basics, Calculus, Statistics and Greek. Plots and Matrices come with the steps that build them: no
  shape is offered that the engine does not know, which a unit test checks against its list of functions.
- **Folded at first,** to its line of tabs, as it lies over the board, whose blocks are pressed to be read. A press
  on a tab opens it, another folds it, and the one left open is remembered on the computer.
- **What is selected goes in the shape's first box,** and the caret in the next. Tab goes from box to box before it
  takes a name that is only proposed for an empty one.
- **By the mouse only:** the keyboard stays in the field, where the same shapes are typed, and found by their name
  with the next piece.
- **The table of the shapes** (`shapes.ts`) is the page's, not the engine's; the search by name reads the same.

### Step 2: the editor, third piece (found by its name)

Item 36, in every field where a formula is typed.

- **In the names' list:** the page's names first, then the functions, the shapes, each drawn, and the other pages'
  names. The word that found one is said before what it is ("aire: Integral, with its bounds").
- **In English and French, with or without accents,** by several words too ("standard dev", "racine carrée"). From
  two letters; one alone finds names only, as it is most often a letter of the formula.
- **The functions of step 1** (`stdev`, `quantile`, `weighted mean`, …) are in the list, with their values said in turn.
- **The example** is the shape's drawing, with its empty boxes; a function has its values said once taken.
- **Words are kept beside the functions** (`proposals.ts`) and the shapes (`shapes.ts`), not in the engine: `area` finds
  the integral, and is not read in a formula. The plot with its area comes with the plots.
- **The letter of a range** (`x` in `int(x; x = 0..1)`) is left as it is: no name is proposed in its place.

### Step 2: the editor, fourth piece (the next steps)

Item 37, under a block selected alone, for what the engine calculates today.

- **A list gives** Mean, Sum, Median and Standard deviation (from two values); **a function of one letter** Derive (four
  times at most) and Table of values, `f([0..5])`, whose ends are changed in its formula. A number, a test, a fault or
  a formula only written gives none.
- **Plot, Histogram, Box plot, Sort, Integrate, Roots, Series, Solve, Simplify, Expand and Factor** come with the steps
  that build them: no button is there that would do nothing.
- **A press makes a block at the right,** where the quick connect would, joined by an arrow and selected, with a formula
  that reads the first by its name. The view moves when the block would be out of sight. One Ctrl+Z takes it all back.
- **A line that keeps a derivative** (`g = f'`) is now a function for the engine as well: `g(2)` calls it, where it
  was read as a product.
- **Chosen by the page** (`next-steps.ts`), not by the server: the result already says whether it is a list or a
  function, so nothing more is sent.
- **On whiteboards only:** a variables page has no arrows, and its lines are written one under the other.

### Step 2: leftovers

Faults found by an earlier build of this step, that this one still had:

- **A `'` right after a name is a prime wherever a formula is read:** drawn, coloured in a line, or cut into its
  values. `f'(x) + f'(x)` was drawn with `'(x) + f'` as a quoted name. `2 A'(x)` is 2 times A', even where A is also
  a unit, and the derivative of a quoted name is written back `'gap-f'′(2)`.
- **Sums one in another** (`sum(sum(…; 1..2; 3); 1..2; 3)`) are drawn at once: the time doubled at each level, and a
  short formula could hang the server.
- **`2 < 3 and 3 < 4` is calculated.** Only one thing said twice in a row, `a = b = c`, is only written. An equality of
  letters nobody has made stays only written among tests joined, `x = 1 or x = 2`.
- **A derivative's result is said in words:** "Second derivative of a function of x".
- **A block keeps the size its formula gives it** when it is moved while the server writes it: its changes are saved
  before the formula or after its answer, never across (`keep`, `change-queue.ts`). The blocks that only read the
  formula, whose own result changes with it, are not kept so.
- **A plot is drawn at once on a page just made:** its curve waited for the first chunk of its page to come, some
  seconds on a busy PC, its numbers alone being seen until then.
- **The exact maths' tests count steps, never time:** 160,000 at most for an integral, 750,000 for the list of them
  (122,217 and 612,137 measured), the same on any computer however busy.

### Step 3, first piece: a curve in its block

`= plot(sin(x))`, `= plot(f, f', x = 0..5)`: a rectangle, a note or another shape shows its curves on squared paper
(items 6, 8, 10, 11 and 15b, for curves of one letter). The next step "Plot" is offered under a function.

- **Sampling (`crates/applied-formulas/src/plot.rs`):** 512 even places first, then halved where the curve bends or
  breaks, then only the points its shape needs, 2 000 at most: a sine is under 200 points. The number of points
  does not follow the block's size, as was written: they are close enough (a three-thousandth of the
  view) for a block that fills the screen, so resizing a block asks the server nothing.
- **The view:** when a pole sends a few values far away, nineteen values in twenty are kept in sight.
- **A budget of its own:** a plot has 400 000 steps besides its formula's, and counts for an eighth of those it spends.
- **Sending (`plot.rs` and `board.plot.ts`):** the points are in the block's text, two characters each, a line of
  its own kind, so undo, copies and chunks carry them with nothing new.
- **Drawing (`board-plots.ts`):** squares, axes and curves are segments of one mesh a plot, drawn over the block's
  body and under its text, kept while it is seen. The numbers are the texts', in both painters.
- **Size:** a block that becomes a plot grows to 320 × 220 at least, once: a size given by hand after stays.
- **The formula is never written over its plot** for now; the field and the inspector show it. The switch of item 7
  does nothing on a plot yet.

### Step 3, second piece: names, titles and marks

- **Each curve bears what was typed of it** (item 9), "sin(x)" or a line's title, after a dash of its colour: the words
  stay in ink, not set as a formula, with whole powers raised and "3 * x" as "3x". A long one is laid on three lines at most, then cut to the room.
- **A function drawn alone is its axis's title,** "F (N)" (item 11), and has no name beside it. The other axis is
  titled by its letter, except an "x" without a unit.
- **`plot(f, g, roots, extrema, intersections)`** (item 12): these three words are the plot's own, whatever lines the page
  has. A curve that only touches zero has a root there; a pole, a step or an end is neither root nor extremum. A mark
  is its curve's colour, or ink where two curves meet, with its two values. Only those in view are marked, 100 of a kind
  on a curve at most.
- **Where the words go (`plots.ts`):** eight places are tried around each mark, and around 24 places of each curve, for
  the one that hides the least. A mark whose value would lie over other words keeps its dot alone.
- **Later:** a press on a mark for its exact value comes with the algebra; reading a mark left without words comes with
  entering a plot.

### Step 3, third piece: sliders

- **A letter nobody has made starts at 1** (item 13), in a box of its own at the plot's left, so that the curve is seen
  at once; under any other formula it stays a value to fill. A plot takes its size when its formula is typed, its letters
  known or not. A letter the page or a variables page already has is read as it is.
- **The sliders are under the plot too,** when it is selected alone: those of the values it reads, through the functions
  it calls, the nearest first, four at most, each with its name and value. They go to its side when the tool bar would
  cover them. The same slider stays under the value's own box.
- **The height is held while one is dragged:** refitted at each move, `a sin(x)` would stand still and only its numbers
  change. Every plot keeps its bottom and top during a trial (`Sheet::hold_views`), except one whose formula is being
  typed, and is fitted again when the value is let go.
- **Measured** on the end-to-end stand, two curves with their roots, extrema and crossings, one slider dragged for 3 s:
  16.7 ms a frame (16.8 at the 95th percentile, one frame of 541 over 33 ms), a trial answered in 4.7 ms, 8.2 at worst.

### Step 3, fourth piece: entering a plot, the preview and the thumbnails

- **A double click enters a plot** (item 14). The wheel zooms both axes about the pointer, a drag pans them, and the
  curve is read under the pointer, a dot on it and its two values beside. The arrows, `+` and `-` do the same from the
  keyboard. Escape or a press outside leaves; "Reset the view" is above the plot, so that it hides no curve.
- **What it shows is kept with the block:** its left, right, bottom and top, in SI units, in a column of its own
  (`variable.view`). A visit is one step of the history. Another formula typed over it gives it back its own range.
- **Each move is a trial,** so the server samples the curve again for what is seen: near a point it is as fine as from
  far. Panned away from every value, a plot is empty and no fault.
- **The curve is drawn under the field while the formula is typed,** by the same words and lines as the block will.
- **The thumbnails and the pages seen from outside** draw the axes, the squares and the curves (item 15), without their
  small numbers.
- **A project of many plots:** each block saved calculated every line of the project again, several times. A name looked
  for now calculates nothing, and a project read again keeps the outcome of the lines a write left alone
  (`Sheet::resume`).
  With 100 plots, 100 blocks made in batches of 50 went from 7.6 s to 0.36 s and one formula changed from 253 ms to
  14 ms; with 1 000 plots, one formula changed takes 128 ms.
- **Measured** (`plots-pan`, `plots-zoom`, `plot-slider`, 1 000 plots of two curves all on the screen, a display at
  55 Hz): panning, zooming and a slider that moves 10 of them each run at 17.7 ms a frame, 18.3 at the 95th
  percentile, no frame dropped: the display's own rate, which the bench's 17 ms cannot be met on. A trial of the slider
  is answered in 12 ms (91 at worst).
- **Known limits:** a value read by 100 plots takes 89 ms a trial, so they follow the slider at about 11 moves a second.
  50 plots pasted at once in a project of 1 000 take 3 s to save.

### Step 3, afterwards: the plots' code, out of the first script

- **Why:** steps 2 to 6 took a whiteboard's first script to 450.3 KB gzipped, over the bench's 442.0 (440.0 before the
  variables pages, and 2). Few boards have a plot, and every one loaded what draws them.
- **What waits** (`plot-drawing.ts`): the plots' layer, their numbers and places, whether a pointer is over
  one; and in chunks of their own the preview under the field and the surface of a plot entered.
- **When it is asked for** (`plot-code.ts`), once a page: by a chunk that arrives with a plot in its texts, by a block written
  with one, by `plot(`, `scatter(` and the others as they are typed, before the server has answered. Nothing is looked for at a frame.
- **Until it is there** a chunk that holds a plot stays in its tile, two seconds at most, so that no block is seen empty first. A
  plot met otherwise is left out, as a text whose font is loading, and laid out again when it comes.
- **A failure** gives the chunk at once, its blocks without their curves, and the code is asked for again after 1 s, 2 s, and
  so on to 30 s.
- **The plots alone were not enough** (443.3 KB). Nothing else of steps 2 to 6 stands apart from what every board needs, so two
  things only a panel uses left the first script too: the icons of the inspector, the menus and the commands
  (`action-icons.tsx`), and the colour picker's pipette (`pipette-board.ts` keeps what the engine gives it).
- **Measured** by the bench's own scenario: 450.3 KB before, 439.1 after.

### Step 4: statistics drawn, fits and laws of chance

- **Alone or together.** `points`, `line`, `scatter`, `histogram` are plots by themselves and pieces of one:
  `plot(x^2, points(Load, Stretch))`. `bars`, `boxplot` and `pie` stand alone: in a `plot` they are refused in words.
- **Names.** The words of a first list written out are labels, whatever lines have these names: `bars([Red, Green],
[3, 5])`. "and", "or" and "not" are words there too, `bars([Salt and pepper, Sugar], [3, 5])`; the formula written
  back puts such a label between quotes. Values given one by one take the names of their lines, a list alone is numbered from 1. An axis is titled by
  the line it draws.
- **Choices made for the person.** A histogram has about as many bins as Sturges' rule says, on round numbers of the
  unit shown, the last one closed; `histogram(Times, 12)` has twelve exactly. A box plot is Tukey's: whiskers to the last
  values within one and a half times the middle half, a dot for each past them. Both ask five values. A pie has eight
  slices at most, the smallest put together, each with its share; it has no axes, so it is not entered.
- **Fits.** `scatter(xs, ys, fit = linear)`, or `quadratic`, `cubic`, `poly(2)` to `poly(6)`, `exp`, `log`, `power`; the
  equation is in the units of the axes. `linfit`, `polyfit`, `expfit`, `logfit`, `powerfit` give functions with units,
  called as any other, and `r2(fit)` reads how well one follows. An exponential and a power are fitted on the
  logarithms, as a spreadsheet does, their R² being that of the values themselves. A line named R2 keeps its name.
- **Laws.** A law is a value ("Normal law (12 s, 0.5 s)"); `pdf(law)` and `cdf(law)` are functions, `pdf(law, x)` numbers.
  A plot of one shows where it is worth seeing; that of whole numbers is drawn as bars. Whole tries, means and degrees
  of freedom go to 1 000 000.
- **Chance drawn, otherwise than written.** The seed is not a column of the line: it follows from the line's id, and
  "Draw again", first of the next steps, writes the next one as a third value, `sample(law, 100, 2)`. So it is kept,
  copied, undone and seen like the rest of the formula. Two lines never draw the same values.
- **Sending.** A curve may start with a sign that says how it is drawn (dots, boxes, slices) and its colour; the places
  named along x follow the titles. A filled shape is one more kind of segment in the plots' shader, so a chart is still
  one draw.
- **What a block may hold.** A block's text has 5 000 signs at most, two a point: the curves and the clouds of a plot share
  2 000 points, the nearest dots being one and the lines smoothed until they fit. Several rich curves in one plot were
  refused by the database before. Bars go to 200, box plots to 40 lists.
- **A plot left gives the keyboard back** to the board: its keys did nothing until the next press (a fault of step 3).
- **Not built:** item 18 (`sort`, `unique`, `filter`, `map`…), which no step holds.

### Step 5: paths, polar curves, equations and regions

- **Written** `plot((cos(t); sin(t)); t = 0..2 pi)`, `polar(1 + cos(θ); θ = a..b)`, `plot(x^2 + y^2 = 4)` and
  `plot(y < x^2 and y > 0)`. They add up with each other, with curves of x and with lists. A plot now takes a second range,
  the height's: `x = a..b; y = c..d`. A path's letter is `t` and a polar's `θ` when no range says it, from 0 to 2π.
- **`y = f(x)` is the curve of f,** sampled and marked as one, though it is kept as it was typed.
- **An equation finds its own room** when no range is given: looked for from -10 to 10, then farther, then nearer. When
  nothing is found, it says so and asks for the ranges: a curve that only touches zero, as `(x - y)^2 = 0`, has no change of
  sign to be found by.
- **Circles are round.** With a path or an equation, a step across is as long as one up, unless both ranges are written.
  The server samples a view larger than what is asked, and the page shows the part its block's shape has room for, up to
  a block twice as wide as tall, or as tall as wide.
- **A region is hatched,** not filled with a colour: it is as sharp at any zoom, two regions are told apart where they
  overlap, and it suits the squared paper. Its border is dashed when it is no part of it (`<`), whole when it is (`≤`).
- **The marks:** roots and intersections on every kind; extrema on curves of x and on paths, refused on an equation.
- **Read under the pointer,** a curve that goes back gives its nearest point.
- **Too much for a block** (5 000 signs) is refused in words that ask for shorter ranges.
- **Measured** in the engine alone: a circle by its equation about 20 ms, a region 30 to 40 ms, a path 1 ms; the worst
  equation tried, all over its view, 130 ms.
- **Not built:** item 9's options, `colour = red, dashed`; a border that is a pole, or where a value jumps, is not drawn.

### Step 6: exact maths

- **The engine** is `crates/applied-formulas/src/exact/`: expressions (`tree.rs`), polynomials, factors and simplifying
  (`poly.rs`), derivatives, integrals and closed sums (`calculus.rs`), limits and series (`limit.rs`), equations
  (`solve.rs`). It knows nothing of formulas; `algebra.rs` reads a formula as an expression and writes the answer as a
  formula again, so that it is set, read by other lines and drawn by a plot. Whole numbers are those of `num-bigint`,
  `num-rational`, `num-integer` and `num-traits` (MIT or Apache-2.0).
- **Exact numbers:** `sqrt(8)` shows `2√2 ≈ 2.828`, `1/3` shows `1/3 ≈ 0.3333`. A result whose figures are already exact
  shows them alone: `1/3 + 1/6` is `0.5`, not `1/2 ≈ 0.5`. An algebra function always shows its exact form. The choice
  Both, Exact or Decimal is the line's (`variable.form`), in the inspector, when its result is known exactly.
- **Letters:** in an algebra function a letter reads a line only when it is on the same page: an `x` made on another page
  left `solve(x^2 = 4)` nothing to look for. With no letter said, it is about the only one there is, else `x`, `t`,
  `θ`, `y` or `z`. A line with a unit stays by its name; a number typed with a unit is refused in words.
- **An answer read by another line** is a function of its letters (`D(2)`, `plot(D)`), a number, or the list of its
  solutions (`S[2]`). An inequality, or a system with several solutions, is refused in words.
- **The written signs calculate:** `d/dx (…)`, `∫ … dx`, `int_0^1 … dx`, `lim_(x -> 0) …`, `sum_(k = 1)^n …`. They are
  stored as `derive`, `integrate`, `limit` and `sum`, which are drawn as those signs.
- **Checks made on each answer:** a solution is put back in its equation with numbers, letters taking values of every
  sign; an integral between two ends is compared with its value by quadrature, and the calculated value is given, said
  so, when they differ or no closed form is found. One that grows without end is refused, at an end or on the way (`1/x`
  from -1 to 1), as is one of a function that has no real value on a part of it. With letters left in it, an integral is
  not checked so.
- **Marks of a plot:** roots, extrema and intersections of curves are told exactly, `(√2, 0)`, when the algebra finds
  them. Those of equations, paths and polar curves keep their figures.
- **Next steps:** a function offers Integrate, Roots and Series too; an answer Simplify, Expand and Factor; an equation
  only written offers Solve, in its own block. The palette has an Algebra tab.
- **Not built as written:** an assumption is given to the function, `simplify(sqrt(x^2); x > 0)`; `assume(x > 0)` for a
  whole page (item 32) is not built. A sum, a product of lists and units inside an algebra function are not read.
- **Budget:** an answer may spend about a tenth of a second, on a stack of its own, so that no formula stops the server;
  past it, "Too long to calculate exactly".
- **Tests:** a table of known answers typed as a person types them (`tests/algebra.rs`), 60 integrals derived back, and a
  thousand expressions made at random, simplified and expanded, worth the same at random points.

Corrected on 2026-12-23:

- **An exact result is the right one or none.** `x = 2π·k + 5π/6` was at times told as `x = 2π·k + 1`: the steps left
  by a calculation stayed on the thread, the next writing spent them, and a product given up is 1. A calculation now
  gives the thread back as it found it, whatever the way out, and each writing has a budget of its own.
- **A complex value given to a letter** was built out of any calculation, and read as 0 on a thread that had calculated
  nothing yet. It is built within one; a development build stops on any expression built out of one.
- **A budget that runs out** is a refusal, "Too long to calculate exactly"; for what is only too long to write, its
  decimal value after `≈`, or "Too long to write" when it has letters.
- **Held by** tests that stop writings and calculations at every step, or nearly, of their budgets.

### Step 7, first piece: tests of hypotheses, and the list functions

Items 18 and 20, and Sort of item 37. The 3D is not in this piece.

- **What a test answers.** Its block says the sentence, then the statistic: "The means differ (p = 0.003), t = 4.214". From
  p = 0.05 it says "No difference shown", never that two means are equal. Under 0.001 it says "p < 0.001", and a p-value
  near the threshold keeps the decimals that tell on which side it is (`p = 0.0496`).
- **Used elsewhere, a test is its p-value:** `T < 0.05`, `if(T < 0.05, 1, 2)`. `pvalue(T)` says it in words, and
  `statistic(T)` reads the t, the z or the χ², from the line of the test or from the test itself, as `R2(fit)` reads a fit.
- **`ttest(a, b)`** is Welch's, two-sided, variances not taken as equal; `ttest(a, μ)` is Student's of one list.
  **`ztest(a, μ, σ)`** takes the standard deviation known, so that one value is enough for it. Lists in two units of a same
  measure are brought together, and a number alone takes the unit of the list.
- **`chi2test(observed, expected)`** refuses rather than warns (item 42) when a count expected is under 5: the law no longer
  says how likely the counts are, so the p-value would be a guess. It also refuses observed counts that are not whole (shares,
  percentages), and totals that differ by more than a millionth.
- **Refused in words:** one value, lists without any spread, different lengths, different units. One list without a spread
  is still compared with one that has some.
- **`sort reverse unique filter map cumsum diff zip`** keep the unit of their list. `unique` keeps the first of the values
  that are equal, within a billionth as `=` does. `filter` takes a function, or tests already made:
  `filter(Stretch, Load > 250 N)`. `diff` has one value less, and a difference of °C is in K.
- **`zip` gives pairs,** a value of its own shown as `[(100 N, 2.1 mm), …]`: `points` and `line` draw them; `sort` (by the first
  of each), `reverse`, `filter`, `map` and `count` take them, the function of a pair having two letters, `(x, y) -> x * y`. No
  list of lists is made of them: `mean`, a list or a place, `Z[1]`, refuse them.
- **`diff` was already `derive`** (step 6), and still is for a formula with a letter nobody has made, a function, or several
  values: `diff(x^2; x)`. What may be a list, `diff(Times)`, is its differences.
- **A line of the page keeps its name.** A line named `sort`, `map` or `filter` is multiplied or called as before, and may
  still be made as `map(x) = …`; the function of that name is then out of reach on that page.
- **A formula that could not be read when it was ended** is kept as typed, and says why as it did while it was typed, on its
  block, on a variables page and to the agents. Once what it lacked is made, such as a function typed after it, it is
  calculated and stored as any other.
- **In the editor:** all are found by their names and their words in English and French, with their values said in turn; the
  Statistics tab has those most used; a list of two values or more offers Sort.
- **Checked** to a billionth (`src/hypothesis.rs`) against SciPy's two published chi-squared examples, and for the rest
  against values worked out apart from the engine with 50 digits. These agree with what R is known to print for Student's
  sleep data and Mendel's peas; R itself was not run.

### Step 7, second piece: surfaces

`plot3d`, of items 8, 15b and 15c. With it step 7 is whole.

- **Both forms:** `plot3d(f(x, y), x = a..b, y = c..d)`, or a function of two letters by its name, and
  `plot3d((x(u, v), y(u, v), z(u, v)), u = …, v = …)`. Up to four surfaces, the number of their colours. A letter with no
  range goes from −5 to 5. Letters nobody made become sliders, unlike units are refused in words, as in `plot`.
- **Sampled by the server:** a square grid of nodes, each a height (or a place) and which way the surface faces there. As
  many as the 5 000 characters of a block's text hold: 47 a side for one z = f(x, y), 33 for two or for a torus. The page
  rounds the surface between them (three parts a cell, cubic), off by a thousandth of the box on a wave.
- **Holes and poles are left empty:** where a surface stops or breaks between two nodes the place is found by halving and
  kept with the grid, so that its edge is clean. A surface that leaves the box is cut at its side.
- **Drawn** by the board's own WebGL 2 context in one antialiased target with a depth buffer, which all the surfaces share,
  then kept in a picture for each block. It is made again when the surface, its turn, its size on the screen (in steps of √2)
  or the place pointed at changes, eight a frame at most: a frame that moves the view makes none and sends nothing. A lost
  context brings all of it back.
- **Entered:** as 15c says. Turning rewrites the first four characters of the block's text on the page alone. The lowest
  view is 5° over the floor, where the axes can still be told apart. The wheel changes x and y, for a parametric surface
  too, which is then cut at the sides of the range. Seen from low, the ring is lowered so as not to cross the numbers.
- **Kept** in the line's `view`, which needed no migration: four numbers as before, or six, the turn and the tilt after
  them, the first four empty when only the turn changed. One visit is one step of the history.
- **Mixed:** heights beside a parametric surface share one scale on the three axes, and no meeting line is drawn.
- **From afar and small:** the numbers go first, then the thin lines, the lines and the floor, the shape last. The shape stays
  in its place in the block as the board is zoomed, rather than growing as its numbers go, which would make it jump.
- **Thumbnails** paint it in the server with the same colours and turn. Painted afresh once (version 9).
- **Agents** read the axes of a surface, their ends and their units, and how many surfaces there are, not their nodes.
- **In the editor:** `plot3d` is found by its name and in the Plots tab; a function of two letters offers Surface.
- **Its code is apart:** 15 kB compressed, with 7 kB shared with the plots, fetched with the first surface,
  and a page of 2D plots fetches none of it. The first script is 439.7 KB, for a limit of 442.
- **In the gallery:** a group of four on "Formulas on a whiteboard": waves, a kinetic energy in its units, a torus, a bowl
  and a slope that cross.
- **Measured,** in a block of 800 by 640: sampled and answered in 16 to 22 ms (median of 25 trials) for z = f(x, y), one or
  two surfaces, 40 ms for a torus, on a gallery of 2 190 bricks. A surface's text is 18 kB, 4.6 to 8.5 kB gzipped. Turned by
  hand, two surfaces, 240 frames: 16.7 ms median, 16.8 at most, 2.5 ms of them on the main thread, at one and two pixels a point.

### Step 9: complex numbers

- **A value of its own** (`src/complex.rs`): two decimals, then what it is exactly, found by the algebra
  (`src/exact/complex.rs`) and kept only when it is near them. In the algebra `i` is the square root of -1, a power as
  any other. `sqrt(-8)` shows `2i·√2 ≈ 2.828i`, `1/(1 + i)` shows `1/2 - i/2 ≈ 0.5 - 0.5i`; `i` is written before a root,
  as `√2i` reads as the root of `2i`. A result that is real is a number, with its marks, its slider and its rest.
- **`i` comes last:** a line named `i` on any page, or the letter of a sum, a list, a function or an equation, wins over
  it. `solve(i^2 = 4)` and `derive(i^2)`, whose only letter is `i`, are still about that letter. A line named `re`, `im`,
  `arg`, `conj`, `module`, `argument` or `conjugate` wins over the function: `Re(2 + 1)` multiplies a Reynolds number.
- **`solve`** gives the complex solutions when an equation has no real one: `x = -i or x = i`, as it writes any two
  solutions, and not `±i`. With at least one real solution the real ones are given alone, as before: `x^3 = 8` gives
  `x = 2`. An equation that has `i` itself gives them all, real ones first. Only a polynomial, or a fraction of two, is
  solved so; any other says "No real solution". Each solution is put back in the equation, and one whose letter is under
  `abs`, `re`, `im`, `conj` or `arg` is not taken for a polynomial. Beyond the fourth degree, or when the exact form is
  long, the solutions are decimals. Several equations with `i` are solved when they are of the first degree; without `i`
  they give real solutions only, and say "No real solution" where they said "No solution", unless they are of the first
  degree. One solution is read as `S[1]`; the whole is no list.
- **Refused in words:** an order (`<`, `>`), a list, a range's end, a rounding, a chosen unit, a complex number with one
  that has a unit, `asin`, `acos` and `atan` of a complex number (and `asin(2)`, as before), a limit, a series and an
  integral between two ends of a formula with `i`. The root of a negative number with a unit is refused as before.
- **What stood in for an error still does:** `iferror(sqrt(-1), 0)` is 0, and so is `iferror(z, 0)` of a line `z` that is
  `sqrt(-4)`: a page written before keeps its answer. A number that has `i` written in its line, or in one it reads, is no
  error: with `z` made as `3 - 4i`, `iferror(z, 0)` is `3 - 4i`. The solutions of an equation are taken as roots are. A
  plot has a gap where a root or a logarithm in it is not real, even when the whole would be (`√x √x`).
- **With the list functions and the tests of step 7:** a list and pairs hold real numbers, so `map([-4, 4], x -> sqrt(x))`
  is refused in words, while `map` may give the `abs`, `re` or `im` of a complex number, and `filter` compare one by `=`.
  `ttest`, `ztest` and `chi2test` take real numbers. `diff(i^2)` still derives by the letter `i`.
- **The proposals say each function once:** `re`, `im`, `arg` and `conj` are in the palette too, and were offered twice. A
  word typed whole comes before those that go on from it: `somme` gives `sum`, the large sign, then `cumsum`.
- **In a formula the letters are real numbers:** `simplify(abs(x + i))` is `√(x² + 1)`. A function the algebra worked out
  so, as the derivative of `|x|`, refuses a complex number.
- **Checked against the engine before this step** on 12 000 formulas made at random without `i`: every number, test, list
  and solution is the same. The eight answers written otherwise had the root or the logarithm of a negative number left
  in them (`ln(-74)` is now `ln(74) + iπ`).

### Awkward points a person met, corrected (2026-12-23)

- **A plot just made, double clicked before the server answers,** is entered once it is answered (item 14), where its formula
  opened again. Escape, a press elsewhere or another object selected meanwhile forgets it. The same holds while the code
  that draws it is fetched.
- **The box a next step makes is seen whole** (item 37). A drawing has its 320 × 220 from the start: its place, its arrow and
  the view are chosen for that size, where the view was moved for the small box it was until the answer. The view moves by
  what is missing and keeps its zoom; again after the answer when the result made the box larger, unless the person moved
  the view meanwhile.
- **Solve always answers** (item 37). An equation with a sign that has no value stayed only written once solved, and showed
  nothing: Solve now asks for its result, so it is solved or says why not, "vec is not a function". It is no longer offered
  under `product(k; k = 1..5)`, whose only equality is a range. The board has its keys back after it, which it had not.
- **A pie is seen as it is typed,** its slices and any bars filled, where the preview drew their outline alone: nothing, for
  a pie. Its names leave room for the shares after them, which were cut in a narrow block.
- **Long names of curves are read whole** where the block has room: up to 120 letters, 240 for all the curves together, on
  three lines at most, then cut by an ellipsis. They were cut at 28 letters, and one wider than its block, as the equation of
  a fit of the fourth degree, was not written at all. Titles of axes and names of bars stay at 28.
- **Bars of whole numbers bear their names** when there are several, or a curve with them: `plot(pdf(binomial(20; 0.3));
pdf(poisson(6)))`, each over its tallest bar. Alone, they have theirs on their axis as before.
- **Left as they are:** a round plot fills a block up to twice as wide as tall (step 5), its curve and hatching stopping
  beyond; a product with its bounds and words between double quotes are only written (formulas-for-people.md, item 33).
