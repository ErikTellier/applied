# Formulas: blocks that calculate, with names and units

- **Status:** Approved on 2026-12-17. Built, steps 1 to 5, by 2026-12-19 (see "As built").
- **Depends on:** the variables and prefabs (`variables-and-prefabs.md`), the arrows' labels
  (`arrow-text.md`), the rich text (`rich-text.md`), the agents' tools (`mcp.md`). All built.
- **Goes with:** `variables-pages.md`, the page where values and formulas are kept in lists. This spec says
  what a formula is and how a whiteboard uses it; the other says what the page looks like and does.
- **Place in the plan:** after the Figma-like design, before the V1 optimisation pass.
- **Design:** https://claude.ai/artifact/9gzXCEzVkAspNUKAGmNRzM, artboards F2 (the formula in the block) and
  F3 (the arrows carry the values), chosen on 2026-12-17; G1 to G3 for the additions.

## Objective

A spreadsheet calculates, but its cells are places: `B7*C3` says nothing six months later, and it cannot be
drawn on. A whiteboard shows a factory or a drone, but its numbers are dead text.

Here **a block is the cell**. It has a name, it holds a value or a formula, and it stands wherever the
drawing wants it. `= Cables / 2` reads the block named Cables, wherever it is, and follows it.

## Use cases

1. **A factory:** "Circuits" is 180 per minute. "Cables" is `= Circuits * 3`, "Cable machines" is
   `= ceil(Cables / 180 per min)`. Circuits goes to 600: every block follows, and the test "Fits one belt"
   turns red.
2. **The same machine, forty times:** "Machine" is written once, with its inputs. It is placed forty times,
   each copy with its recipe. The arrows between them carry the flows.
3. **A drone's arm:** its length on the drawing is the variable `L` of the page "Arm". Changed on the
   drawing, it changes the bend, and the arm's test turns red.
4. **A wrong formula caught:** `R = Vs - Vf / If` is refused: volts and ohms do not subtract.
5. **A theorem tested:** `isprime(n^2 + n + 41), n = 0..N` answers "False from n = 40".
6. **The other way round:** "I want gain to be 0.7, by changing C" answers 16.2 nF, then 15 nF, the nearest
   part sold.
7. **A part that is never exact:** R is 500 Ω ± 5 %. The test on its heat says whether it
   holds in the worst case.
8. **An agent** writes a page of calculations, reads back the results and the errors, and corrects them.

## Key functionality

### Names

1. **A line** is a name with a value, a formula or a test. It is the variable of today
   (`variables-and-prefabs.md`) with three things more: a formula, a unit and a page.
2. **Every line has a page:** a variables page, or the whiteboard its block is on. None is ever unsorted.
3. **A name is read by its place:** `L` alone is the page's own; `Arm.L` is the page Arm's. When a page has
   two `L` in two sections, `Tube.L` says which. The nearest wins: the page's own
   names, then the other pages'.
4. **Names may have spaces:** "Cable machines". Two words side by side are always one name, as a
   multiplication is always written. A name starts with a letter and holds none of
   `+ - * / ^ ( ) , = < > % .`; one made before with such a sign is written in quotes: `'gap-small'`.
5. **Renaming breaks nothing:** a formula keeps the line it reads, not its spelling. Moving a block breaks
   nothing either.

### What a formula is made of

6. **Operations:** `+ - * / ^`, brackets, `%` after a number (`5 %` is 0.05). `×`, `÷` and `−` are read too.
7. **Comparisons:** `<`, `<=`, `>`, `>=`, `=`, `!=`, joined by `and`, `or`, `not`. A formula that ends in
   true or false is a **test**. Two numbers are equal when they differ by less than a billionth.
8. **Functions:** `sqrt abs min max round floor ceil mod sum if sin cos tan asin acos atan ln log exp
isprime`. `if(test, a, b)` calculates only the side it takes.
9. **Constants:** `pi`, `e`, and `g` (9.80665 m/s²). A line of the same name on the page wins.
10. **Over a range:** `sum(2*k - 1, k = 1..n)`, and for a test `isprime(n^2 + n + 41), n = 0..N`. A test over
    a range says "True, 51 of 51" or "False from n = 40".
11. **Decimals:** a point in a formula, as the comma separates arguments. A value's field takes both.

### Units

12. **A value may have a unit,** and every calculation carries them: V divided by A gives Ω. The prefixes
    (n, µ, m, k, M, G) are handled, so `10 kΩ * 10 nF` is 100 µs.
13. **What cannot be is refused,** in words: "V and Ω cannot be subtracted".
14. **In a formula, a word after a number is its unit:** `250 mW`. `per` divides units: `180 per min`,
    `9.8 m per s^2`. Without it, `3 kN/m` would be unclear: is m a metre, or the mass of the page?
15. **The known units:** the SI's and their usual names (Ω, V, A, F, H, W, N, Pa, Hz, J, g, L, °), min, h,
    day, inch, foot, px, € and $ (each its own, never converted). °C and °F are given and shown, and
    calculated in kelvins.
16. **The result's unit** is found by itself, with the prefix that reads best (1.592 kHz). It can be chosen.
17. **Nobody has to use them:** a number without a unit is a plain number.

### On the whiteboard

18. **Typing `=` first in a block's text makes it a formula,** as in Excel. A block made so takes a name by
    itself ("Block 1"), shown ready to be typed over. `'=` writes a text that starts with "=".
    Texts already on a board that start with "=" stay texts.
19. **The block shows three parts:** its name, its formula, its result, each shown or hidden in the inspector.
    A block that holds a given value shows its name and the value.
20. **While typing:** the names and functions that fit are proposed, with their current value; the result
    changes live; the blocks read are outlined, each in the colour of its name in the formula. A click on a
    block writes its name.
21. **A given value** is changed by a double click on the block, or by the slider of its inspector.
22. **A line of another page can be shown:** "Show a value" places a block that shows `Arm.L`. Changing it
    there changes it at its place.
23. **A test** is green or red, with the word True or False: the colour is never alone.
24. **A test may watch an object:** the arm of the drawing has "Stiff enough". While it is false the arm is
    outlined in red with a mark that says why. Its own colours are not touched.
25. **A length on a drawing:** a width or a height linked to a line in mm follows it at the page's scale
    (1 mm is 1 board unit, changed in the page's inspector). What follows is a size. The bend drawn on
    artboard G1 is the mock-up's own: no object is bent by a number.
26. **A copied block** takes a new name ("Cables 2"). Blocks copied together read one another, not the ones
    they were copied from. So do the blocks of a prefab: each copy calculates for itself.

### A calculation written once

27. **A calculation** is a section of a variables page marked as such: its inputs, its formulas, and the
    results to show. "Machine" has `time`, `makes`, `speed`, and gives `machines`.
28. **It is placed as one block** on a whiteboard, or as a section on a variables page. A copy has a name
    ("Cables") and its own inputs; its results are read from outside by `Cables.machines`.
29. **A formula changed in it** changes in all its copies, which keep their inputs.

### The arrows

30. **An arrow's label may be a formula** (`= Cables`): it shows its result.
31. **A calculation may speak to its arrows.** In its lines:
    - `leaving` and `arriving` are the totals of the arrows that leave it and arrive at it;
    - a line marked "Given to the arrows that arrive" (or leave) is the value those arrows carry.
32. **An input may belong to each arrow.** "Machine" gives its arriving arrows `out * takes / makes`, where
    `takes` is the arrow's: 3 on the cables' one, 1 on the iron's. It is set with the arrow selected.
33. **An arrow given a value by both its ends** is an error that says so. One given by none carries nothing.
34. **Arrows are never required:** the names do the same work without them.

### The two modes

Simplified is a plain whiteboard (`variables-and-prefabs.md`, item 34). Typing `=` in a block makes a formula
there too, as it shows nothing to who does not use it. Finding a value, the tolerances and the values given
to the arrows (items 31, 32, 35 and 36) are set in Advanced alone; what was set there calculates in both.

### Finding and doubting

35. **Find a value:** from a formula's inspector, "I want … to be …, by changing …". It gives the value, or
    all of them when there are several, or says there is none in the range searched. For Ω, F and H it also gives the nearest
    part sold (the E24 series for Ω, E12 for F and H). Nothing is changed until "Use" is pressed.
36. **Tolerances:** a given value may have a ± in its unit or in %. A formula then shows its range.
37. **A test with tolerances** answers one of three:
    - **True:** it holds in every case, and this is certain;
    - **False at worst:** a case that fails was found, and is shown;
    - **Not sure:** neither could be settled.
38. **A test is not a proof:** one over a range says what was tested, and the page says no more than that.

### Errors

39. **An error is in words, on its block:** "Cable is not a name here. Cables?", "Divides by 0", "V and Ω
    cannot be subtracted", "Too long to calculate".
40. **A loop** (A reads B, which reads A) is named on each of its lines: "Loop: A, B, A".
41. **What reads an error** says which one it waits for, so that the first fault is found in one press.
42. **A line deleted** leaves "Cables was deleted" on what read it. Undo gives it back.

### For the agents

43. `set_variables` takes `page`, `formula`, `unit` and `tolerance`; the page must be named.
    `read_variables` gives each line's result or error.
44. `edit_whiteboard` and `draw_diagram` take `"name"` with `"formula"` or `"value"` on a block, `"formula"`
    on an arrow, and `"calculation"` with `"inputs"` to place a copy. Their answer lists the errors made.
45. `find_value` gives what "Find a value" gives, and changes nothing.

## Technical requirements and design

### One engine, on the server

- **`crates/applied-formulas`**, a crate of its own without input, output nor database: it reads a formula,
  carries the units, orders the lines and calculates. Every rule above is tested there.
- **It runs on the server alone.** The server is on the same PC: a page asks it at each change of a slider
  or a letter, and is answered within a frame. The alternative was to run the same engine in the page too,
  by WebAssembly: one more tool to build and load, worth it once a server is far away, with collaboration.
  The crate is kept pure so that this stays possible. A second engine in TypeScript is refused: two would
  differ one day.
- **While dragging or typing,** the page asks for a trial: the server calculates and answers, and writes
  nothing. One request is in flight at a time and the last one wins. On release the change is written, in
  one step to undo.

### Calculating

- **Only what changed:** the lines form a graph, kept in memory. A change calculates the lines after it, in
  order, and stops where a result comes out the same.
- **Numbers** are 64-bit floats. Whole numbers are exact up to 2^53, the limit of `isprime` too.
- **A unit** is a set of exponents (the seven of the SI, px, € and $), counted in halves so that a square
  root is allowed, and a factor.
- **Limits:** 1 000 characters and 64 levels of brackets a formula, 100 000 steps a range, and a budget of
  operations for a whole change, past which the line says "Too long to calculate". A formula can
  neither hang the server nor reach a file or the network.
- **Finding a value:** the range is searched for a change of sign, at regular and at growing steps, then
  closed on by halves. A value where the curve touches without crossing may be missed, and the answer says
  which range was searched.
- **Tolerances:** "True" comes from a calculation on intervals, cut finer until it settles or its budget is
  spent; it can be too careful, never wrong. "False at worst" comes from a case really calculated, the
  extremes first. The range shown is the one found by those cases.

### Storing

- **`variable`** gains `formula`, `unit`, `tolerance`, `section` and its page. The limit of 1 000 goes to
  20 000, and the names are unique in a section, no longer in the project. The kind "test" is added.
- **A formula is stored with the ids of what it reads** (`{12} * 3`) and shown with their names.
  `variable_read` (line, reads) gives both directions.
- **`brick_formula`** (brick, line, the parts shown) and **`arrow_formula`** (arrow, line, its own inputs).
  `calculation_copy` (its line, the calculation, its inputs). `brick_test` (brick, test).
- **A block's result is written in its text,** as a linked number is written on its brick today: the engine,
  the hit test, the chunks, the preview and the thumbnails read it as any text. A result that shows the same
  text writes nothing.
- **What the text lacks:** today a line of a rich text has one style. The block needs a line of another size
  and grey or blue words in one. The rich text gains three kinds of lines (name, formula, result), in both
  languages and in the shared fixtures. This is the one change to a drawing path, and is measured alone.

### Performance, to be measured

- A trial over 1 000 lines: answered within 8 ms, so that a slider keeps every frame under 33 ms.
- A change that reaches 10 000 lines: calculated within 50 ms, its blocks saved within 2 s.
- A board of 1 000 000 bricks of which 10 000 calculate: no figure of the baseline moves.
- A board without a formula: nothing more is loaded, read or sent.

## Steps

Each is merged when it is done. The variables pages come second, as the lines need a home.

| Step | What                                                     | Items                            |
| ---- | -------------------------------------------------------- | -------------------------------- |
| 1    | The engine: names, formulas, units, tests, errors        | 1 to 17, 39 to 42                |
| 2    | The variables pages                                      | `variables-pages.md`, its step 1 |
| 3    | The blocks, the values and the tests on the whiteboard   | 18 to 26                         |
| 4    | The calculations written once, and the arrows            | 27 to 34                         |
| 5    | Find a value, the tolerances, and the cases side by side | 35 to 38                         |

The agents' tools (43 to 45) come with the step that brings what they reach.

## Tests and benchmark

- **Engine:** each rule, each error; the results of the six examples of the artboards, calculated apart; a
  thousand random formulas read, written and read again the same; a formula past each limit.
- **Server:** a rename, a move, a deletion and its undo; a change carried to the pages open; the migration.
- **E2E:** use cases 1, 2, 3, 6 and 7, each read again after a reload.
- **Bench:** the first three figures above.

## Acceptance criteria

1. The eight use cases, in the running app, the desktop one included.
2. The factory of artboard F3 is drawn by hand from an empty page, with "Machine" written once.
3. A formula whose units do not match never gives a number.
4. A board made before draws the same pixels, and its variables keep their values and links.
5. Every action has an icon with its name and key in its tooltip, and is reached by the keyboard.
6. `pnpm check:full` passes, and the bench against its baseline.

## Out of scope

- **Proofs and symbols:** solving or simplifying `x` on paper, derivatives, matrices, complex numbers.
- **A programming language:** functions defined in a formula, texts calculated, dates, files, the network.
- **Formulas that give a colour,** and a formula typed in an inspector's field: the field takes a line.
- **Loops that settle by themselves** (a factory that feeds itself): an error for now.
- **Chances:** a tolerance is a worst case, not a distribution.
- **A project's own units** ("plate", "circuit").
- **Conditions in Play:** they can read the tests, in a spec of their own.

## Open questions, answered

Each takes its recommended answer.

1. **Does a block belong to its whiteboard?** The rule was that every variable is made in a variables page.
   Asking for one at each `=` would break the gesture. Recommended: a block's line is its whiteboard's, so
   it has a page all the same; colours and text styles are made in a variables page only. "Move to a
   variables page" is in its menu.
2. **Are units there from the first step?** Added later, they would change every formula written. The price:
   `Cables / 180` becomes `Cables / 180 per min`. Recommended: yes, and whoever wants none gives none.
3. **Is `per` the right word** to divide units in a formula? The alternative is brackets: `180 [/min]`.
   Recommended: `per`, which reads aloud.
4. **Is the engine on the server alone?** Recommended: yes, until collaboration.

## Validation

Approved by the user on 2026-12-17, with the recommended answers and the two modes as said above.

## As built

### Step 1: the engine (`crates/applied-formulas`)

- **Its parts:** `lex.rs` and `parse.rs` read and write a formula, `unit.rs` the units, `eval.rs` calculates,
  `names.rs` binds names to ids and back, `sheet.rs` orders the lines (Tarjan's rings, without recursion)
  and calculates only what a change reaches, `fault.rs` says the errors.
- **Read more than asked:** `√`, `π` and raised figures (`n²`, `L³`) as a printed formula writes them; a
  leading `=` is skipped; `≤ ≥ ≠ ==` and `<>`. They are written back as `sqrt(…)`, `pi` and `^2`.
- **In a formula, units after a number** are joined by `·` and divided by `per` (`3 kN per m`,
  `9.8 m per s²`); `kN/m` is read so only in a unit's field. A word after a number that is no unit says
  "Cables is not a unit. To multiply, write 2 * Cables".
- **A name may end with a whole number** ("Cables 2", as a copied block is named), since a number after a
  name could not be a product anyway.
- **The nearest name:** the range's letter, then the page's own lines (the section's first when the page
  has two), then the constants, then the other pages'. `Tube.L` is the section Tube of this page, else the
  page Tube, else a section Tube elsewhere. A name shown takes the shortest spelling that reads the same
  line from there.
- **The unit of a result:** the one typed is kept while it reads well (540 /min, 25 px, mm⁴); a product of
  units written with one same symbol keeps it (mm × mm is mm²); else the natural one with its prefix
  (1.592 kHz, 36.85 MPa), else a named unit and a base (V/m), else the bases (m/s²).
- **`round`, `floor` and `ceil`** work in the unit shown (`round(2.4 mm)` is 2 mm), after a number a hair
  from a whole one is taken as whole (`ceil(540 / 180)` is 3).
- **A test over a range** stops at the first case that fails.
- **"Waits for"** names the first fault of the chain, not the line next to it, so one press finds it.
- **Budgets:** 2 000 000 steps a line and 20 000 000 a change. A line the change left without steps is
  tried again at the next change; one too long by itself is not, until it or what it reads changes.
- **Tests:** 40 (`tests/`): each rule and error, the six artboards' examples, a thousand random formulas
  written and read back the same, each limit, a chain of 20 000 lines. The performance figures are
  measured with step 2, which brings the server's side.

### Step 2: the server's side, with the variables pages (`variables-pages.md`)

- **The lines** are calculated by the server alone (`crates/applied-server/src/lines.rs`): every write
  recalculates what it reaches, and a formula's result is written on the bricks that follow it. Formulas
  are kept with ids; a name not found yet is bound when its line is made.
- **Storage:** the table `variable_read` was not made. The graph of the lines is kept in memory and
  answers both ways, what a line reads (each line's JSON carries `reads`) and what reads it.
- **Routes:** `POST /v1/variables/trial` (a value tried, nothing written), `POST /v1/variables/curve`
  (the points of Try a range in one request; a test's are true or false), `GET /v1/pages/{id}/uses` and
  `GET /v1/variables/{id}/bricks` (each page's bricks with their box).
- **A test over a range** checks every case, still bounded by its steps, and keeps the failing ones (the
  first 1 000): a result's `fails` is a list, with `from`, `first` and `letter`. Its text says
  "False from n = 40", on the page's row as in the inspector.
- **The unit a result is shown in** may be chosen with the line (its `unit`, "Shown in" in the
  inspector). The engine names a unit from its dimensions alone, so N × mm comes out in J: a torque is
  shown in N·m only when chosen so. A unit chosen whose dimensions differ from the result's is a fault.
- **A colour line** is typed "#light / #dark"; its `input` shows both when they differ.
- **Refusals** keep their place, `variables[0]: input: …`, for the agents; the page shows the words
  alone.
- **The agents:** `set_variables` must name its page and is refused with the list of the pages
  otherwise; `create_page` takes `kind: "variables"`.
- **Measured** (release): 1 000 chained lines made in 124 ms, a change recalculated in 35 ms. A page of
  1 000 lines opens in 187 ms (e2e). The bench's scenarios (`variables-slider`, `lines-reach`) are
  written; not yet run in Edge against the baseline.

### Step 3: the blocks

- **A block's formula** is kept beside its brick (`brick_formula`); the server writes the block's text as a
  rich text of up to three lines, so that the engine draws it as any text. The page never writes it.
- **The unit in a block** is in the size of its result, in grey. The tones of a formula's names do not go on
  when it wraps to a second line. A free text that shows a test has no fill to turn green or red.
- **Typing:** `=` first in a text opens the editor; a press on another block writes its name; `'=` writes a
  text. The editor's code comes with the first formula, or as a text opens.
- **A length on a drawing** goes both ways when it is a value given: resized or typed on the drawing, the
  line changes, and all that follows it; its link is kept. A length a formula gives is cut from its drawing.
- **The inspector's section** is loaded only in a project with a number, a formula or a test.

### Step 4: the calculations and the arrows

- **A copy is a section** of its own (`copy_of`), on a variables page or on the whiteboard of its block. Its
  lines are lines as any other (`Cables.machines`); the server writes them again when the original changes,
  all but the inputs.
- **What a line is** (input, step, result), what it gives to the arrows, and whether each arrow may have its
  own value of it, are set in the line's inspector; left alone, they are told from the formulas.
- **Placing:** the button of the section's head, or Insert's group "Calculations", takes it in hand; a press
  on a whiteboard places it, "Place X here" at the foot of a variables page too. Escape puts it down.
- **An arrow** between a block that gives and one that asks carries the value by itself. Its inspector says
  what it carries and who gives it, and has its own inputs. `=` in its label makes a formula; a label
  written by hand is left alone until it is emptied. Copied, pasted, deleted and given back, it keeps
  what it had.
- **Simplified** shows what is calculated; the arrows' values, the tolerances and the search are set in
  Advanced.

### Step 5: the value found, the tolerances, the cases

- **Find a value** answers every value in the range, by rising value, each with the nearest part sold (the
  E series) and what that one gives. Nothing changes until one is used.
- **A tolerance** is in per cent or in the value's unit. A formula says its range; a test true as given but
  not in the worst case says "False at worst" and which values make it so; one the engine cannot decide
  says "Not sure". The ranges are left out of a trial that changes many lines.
- **The cases** are in `variables-pages.md`.

### The agents

- `set_variables` marks calculations and lines; `edit_whiteboard` and `draw_diagram` take `formula`,
  `value`, `calculation` and `inputs` on blocks and arrows, and answer `results` and `errors`; `find_value`
  asks by names. No tool sets the cases.
- An agent's step undone from the journal gives back the formulas it changed, as they were.

### Measured (release, 2026-12-19, on a PC busy with other programs)

- A trial over 1 000 lines: 1.4 ms, for 8 asked (14 ms at first). The lines stay calculated
  (`App::engine`) as long as what they are read from is the same (`lines::digest`, 6 ms for 10 000 lines,
  asked only when the file was written since): a save, a brick moved or a chunk baked calculates nothing
  again for the next trial. A trial shares the lines instead of copying them, and writes its answer as it
  finds it.
- A change reaching 10 000 lines, tried just after a save, as the bench does: 22 ms in the bench (up to 43 ms when the PC is busiest), for 50 asked
  (149 ms before); 280 to 470 ms saved with 1 000 bricks that follow, for 2 s asked.
- The slider dragged with its curve over 1 000 lines: 5.6 ms a frame. Edge compiles its shaders for that panel
  at the first drag of a browser that never drew it, about 95 ms once; the bench drags once before it
  measures.
- The first script: 451.0 kB compressed, 0.4 kB more than before the variables pages. The inspector's rows, which
  Play's context brought in, the versions' dialogs and the agents' panel now come when they are opened.
- The whole bench was run in Edge (`docs/bench/2026-12-19.md`) beside a game using most of the processor:
  several frame intervals were 11 ms at the median, for 5.6 in the baseline of 2026-12-13, within the 16.7 ms
  the engine asks. The baseline was not changed.
- Not yet measured: the frames with 10 000 objects that calculate on a board of 1 000 000.

### What a write says again (2026-12-23)

- **Found by measuring:** a write that touches a formula took 150 to 400 ms on the example. Almost all of it was the
  tolerances: each of the 335 lines, plots and surfaces included, was calculated again to know whether a value with a
  tolerance is behind it, twice a write, for two tolerances in the whole project.
- **Now** a line no tolerance reaches is told by what it reads, nothing being calculated (`doubt.rs`). A formula is read
  from its text once a write instead of about six times, the lines calculated by a write are handed to its answer, and
  the result of a line the change does not reach is the one said before (`Engine::told`).
- **Said again:** what reads, near or far, a line whose value, formula, unit, name, title or tolerance changed, or
  that was deleted or given back; what reads the arrows' values and totals, always; everything when the decimal sign
  changes. Nothing is kept from one run of the server to the next.
- **Held by a test** (`quick_writes.rs`): changes drawn by chance on the example, 24 kinds and their undo, and after each
  one what the page is told and what the blocks show beside the same calculated from nothing.
- **Read again, when it is all that changed:** the text of a box that an arrow brings and no formula read yet, and the
  order of a section's lines, which `values(Section)` follows. The first was kept from before in what the page is told
  while the block showed the new one; the second only when another program wrote the file.
- **Blocks of copies made out of a batch** (2026-12-23): a copy switched to a variant that has one more block shows it
  calculated at once; it waited for the next batch written on the same thread. One only shown by Play, or in a batch
  refused, is forgotten: the next brick drawn took its id, and its formula.
- **Measured** (medians of 40, three runs, a busy PC): a value read by one block 369 to 414 ms before, 19 to 29 ms now, a slider of Test flights 354 to 392 before, 13 to 33 now,
  a formula 349 to 382 before, 19 to 34 now, a plain box's text 171 to 184 before, 8 to 11 now. A box moved without its text takes 3 ms, as before.
