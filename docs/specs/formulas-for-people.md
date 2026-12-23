# Formulas for people: typed as in Excel, set as on paper

- **Status:** Approved on 2026-12-19, with its recommended answers. Steps 1 to 5 built (see "As built"),
  the user's corrections on the whole still to come.
- **Depends on:** `formulas.md` and `variables-pages.md` (built), the rich text (`rich-text.md`), the texts
  drawn in HTML and on the GPU (`html-texts.md`, `typography.md`).
- **Replaces:** in `formulas.md`, items 4, 6, 8, 11, 14, 18 to 21, and 39 for a text half typed; in `variables-pages.md`,
  items 2 to 5 and 16, and where the rest of them is shown (items 51 to 53 here). What they say and this spec does not contradict stays: the engine on the server, the ids
  kept in a formula, the calculations, the cases, the tolerances.
- **Design:** https://claude.ai/artifact/9gzXCEzVkAspNUKAGmNRzM, the row "Des formules faciles à écrire",
  artboards H1 to H4; the row "Le rectangle", I1 (chosen on 2026-12-19; I2 and I3 were not); the row
  "Chaque chose à sa place", J1 and J2. H1, H2, I1, J1 and J2 work: type in them. Where H1 or H2 differ from I1,
  J1 or J2, the later ones are right: a variables page no longer looks like H2.

## Objective

The formulas of today calculate correctly, and nobody wants to use them. Writing one asks a person to learn
the app's grammar first: name every box, put a unit in each number, write every multiplication, use a point
and never a comma. The help that should carry them, the list of names, is cut or hidden.

Two things are wanted instead. **To calculate, type as in Excel:** start with `=`, press the things to use,
read the result. **To model, see the formula as on paper:** type Manning's on one line, get its fraction, its
powers and its indices, and keep it beside its name and a sentence.

**Each thing has its place.** What is tried and watched is on the whiteboard, in plain boxes. What is settled
and used everywhere, the constants and the design's tokens, is on a variables page. One way to write, the same
in both: `name = value` or `name = formula`.

The rule for every choice below: what a person types is read, not corrected, and the formula set as maths
shows what was understood.

## What was found

The same gestures as the user's, done again in the running app on 2026-12-19.

| What was done                                             | What happened                                                                        | Item       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------- |
| A name typed in the last row of a page                    | The list is cut by the table; from the field that adds a line, it is not seen at all | 1          |
| `t` typed on a page that has `time` and `takes`           | Other pages' `Tile` and `title` come first, without their page or value              | 2          |
| A word half typed                                         | Already an error in red: "t is not a name here. C?"                                  | 7          |
| `=` in a block, then a press on the box "12"              | The editor closes and the formula is lost                                            | 5, 8, 12   |
| Arrows drawn from "12" and "3" to the block               | They bring nothing to its formula                                                    | 14         |
| `2*3,5`                                                   | "Write a range as n = 1..N"                                                          | 18         |
| `max(1;2)`, `MAX(1,2)`, `SUM(1,2)`, `IF(…)`, `average(…)` | Refused                                                                              | 18, 21, 22 |
| `2(3+4)`, `2pi`, `3 x`, `1 000 * 2`                       | Refused                                                                              | 19, 20     |
| `10 + 5 kg`, `180 /min`, `3 m/s`                          | Refused                                                                              | 26, 27     |
| `\|-3\|`, `5!`, `Q = 2*3` in a block                      | Refused                                                                              | 22, 24     |
| Manning's formula, its letters not made yet               | "A is not a name here. a?"                                                           | 16         |
| `(8 m)^(2/3)`, so Manning's with its units                | "m cannot be raised to 0.6667"                                                       | 28         |
| `sin(90)`, `100 + 10%`                                    | 0.894 and 100.1, without a word                                                      | 25         |
| A variables page at 1 024 px                              | "machines" broken in two, three outlines one in another, two texts overlapping       | 42, 43     |

## The user's remarks, and what answers them

| Remark (2026-12-19)                                              | Answered by              |
| ---------------------------------------------------------------- | ------------------------ |
| "It works but it is very annoying to use"                        | The whole; criterion 1   |
| Maths formulas, fast, to model (Manning, Darcy, Bernoulli)       | 16, 19, 30 to 40; H2, H3 |
| "The selection box does not show, and it is not practical"       | 1 to 8; H1, H2           |
| "Much closer to Excel's formulas"                                | 5, 6, 8 to 12, 18 to 23  |
| "Why type the value's type with the value? It skews the writing" | 26 to 29                 |
| The picture with 12 and 3 and arrows                             | 12 to 15; H1             |
| A rectangle with a title, and a text or a formula                | 46, 47; I1, chosen       |
| "The way values and formulas are made here is complex"           | 41 to 44, 51 to 53; J2   |
| Constants and tokens on a variables page                         | 48; J2                   |
| On the whiteboard, what is edited fast, to see what it changes   | 49, 50; J1               |

## Use cases

1. **A sum on a whiteboard:** two boxes hold 12 and 3. `=` in a third, a press on 12, `*`, a press on 3,
   Enter: 36. 12 becomes 20: the block says 60. No name was asked for.
2. **With arrows:** the two boxes point at the third. `=` there proposes 12 × 3 and 12 + 3 at once: one key.
3. **Manning:** `Q = 1/n A R_h^(2/3) S^(1/2)` is typed in one go. It is set as on paper, and four values
   wait for n, A, R_h and S. Filled, Q is 22.4.
4. **A course sheet:** a text holds three bullets: a name in bold, a formula, a sentence. Darcy's has vectors
   and is never calculated. It shows no error.
5. **Someone who knows Excel** types `=SOMME(` or `=SUM(`, presses five boxes, and closes the bracket.
6. **A comma and a point:** `2,5 * 4` gives 10, on a French PC as on an English one.
7. **No unit at all:** a whole page is written with plain numbers, and no unit is ever asked for or shown.
8. **A tube that bends too much:** L, D and d are boxes on the whiteboard, E is on the variables page. L is
   pressed and slid to 300: the results, the test and the drawing's length follow the hand.
9. **The page's unit goes from 8 to 10:** on the variables page, one number. Every gap that comes from it follows.
10. **A unit added later:** "mm" is put beside one value. The formulas that read it go on calculating.

## Key functionality

### The field, the same everywhere

One field is used in a block, an arrow's label, a page's cell, the field that adds a line, and the inspector.

1. **The list is above everything.** It is drawn in the window's top layer, never inside the table or the
   card: nothing cuts it. It opens under the word being typed, or over it when there is no room, shows up to
   8 rows and scrolls past them.
2. **What it proposes, in this order:** what the arrows bring; this page's names; the functions; the other
   pages' names, each with its page. In each group, names that start with what is typed, then names with a
   word that starts so, then names that contain it; the last used first. Each row has the name, its note, and
   its value now.
3. **It opens by itself** at the first letter, and after `=`, an operation, `(` or `;` where a value is
   expected. There it shows the arrows' values and this page's only.
4. **Taking a row:** Tab or a press. Enter takes it only after ↑ or ↓ was used: otherwise Enter ends the
   formula, as in Excel. A function comes with its bracket open.
5. **What is typed is never lost.** A press elsewhere, another window or a reload keeps the formula, even
   unfinished: it is shown in grey, "to finish". Escape closes the list, then gives up the change; Ctrl+Z
   gives back what Escape dropped.
6. **Inside a function,** its form is shown under the field, the value being typed in bold:
   `round(value; digits)`.
7. **No error while typing.** The result follows each key while the formula can be read, and is left blank
   when it cannot. An error is said once the field is left, or 1 s after the last key with the list closed. The wrong
   part is underlined in the formula.
8. **The keys:** `=` on a box selected starts its formula; F2 or a double click changes it; Enter ends it and
   goes to the line below on a page; Tab goes to the next cell; a closing bracket forgotten at the end is added.

### Pointing, as in Excel

9. **Where a value is expected, a press writes it.** On a box, a cell of the page or a result, what is
   pressed goes in the formula. A second press in a row replaces the first.
10. **The arrow keys point too,** at the same places: on a page, the cells; on a whiteboard, the nearest
    box in that direction. Elsewhere in the formula, they move the caret.
11. **Several at once:** a drag over boxes or cells, or Ctrl and presses, writes them separated by `;`. In
    `sum(`, a section's title or a frame stands for all the values it holds: `sum(Costs)`. One added there
    later counts.
12. **What is read has a colour,** the same in the formula and around its box or cell. Each is one piece: the caret goes
    over it and Backspace removes it whole.

### Boxes that hold a number

13. **A box whose text is a number is a value.** "12", "1 200", "3,5", "12 kg" or "Width = 12" can be pressed
    or pointed at. Nothing is asked and the box looks the same. In a formula, a box without a name is shown by
    its number in its colour: `12 * 3`, and it is the box that is read, not the number. Changed there, the
    formula follows. "Width = 12" typed in a box makes Width its title, and 12 its content.
14. **An arrow brings its value.** The boxes whose arrows arrive at a block come first in the list. While
    the formula is empty, their product and their sum are proposed, with their results. `arriving` is their
    total, whatever their number, with those that calculations give (`formulas.md`, item 31). Drawing an
    arrow never changes a formula already written.
15. **A box has no title until one is given.** "Block 1" is gone: a formula's box shows the formula set
    and its result. `Area = 12 * 3` typed in a box gives it the title Area.

### Letters not known yet

16. **They become values to fill.** When a formula is ended, each letter or name nobody has made is made, empty,
    and the keyboard goes to the first. On a whiteboard they are boxes placed on the left of the formula, titled, in one
    column; on a variables page, lines above it. Names already on the variables pages (E, g) are used and not made
    again. The result says "Waits for A, R_h and S", in grey: it is not an error. Ctrl+Z takes them
    back, and "Only written" (item 31) too, those still empty.
17. **A slip is not a new letter.** For a word of 4 letters or more that differs by one from a name of the
    page ("Cabels"), the name is offered first, and one press takes it.

### What is read

H4 shows each case with how it is set.

18. **Comma or point.** Both are decimal signs. Numbers are shown everywhere with the PC's own. Values are
    separated by `;`, and it works on every PC.
    - Where the PC writes 2,5: a comma between two digits is decimal everywhere, `max(2,5)` included, as in
      a French Excel. A comma followed by a space separates.
    - Where the PC writes 2.5: a comma separates inside a function's brackets, and outside them is decimal,
      or marks the thousands when exactly three digits follow (`1,200`).
19. **A product without its sign:** `2pi`, `2(3+4)`, `3 x`, `A R`, `(a+b)(a-b)`.
    - **Written without a space, it holds tighter than `/`:** `V^2/2g` is V² over 2g, and `1/n A` is 1/n times
      A. The fraction set on the screen shows which one was read.
    - **Two words side by side** are the longest name that exists, "Cable machines" first. Single letters that
      are no name together are a product. Two longer words that nobody has made are one new name.
20. **Thousands** may have spaces: `1 000`, `25 000 000`. Figures not grouped by three are refused as today.
21. **Capitals do not matter** for functions. For names, the exact one first, then the one that differs by
    its capitals alone if there is only one: `R` and `r` may both exist.
22. **Functions added,** under their usual names: `average median count product sign iferror`, `round` with a number
    of digits, a list in `sum` (`sum(a; b; c)`), `n!` and `|x|`. `sum(2k - 1; k = 1..n)` stays.
23. **Excel's names are read, French ones too:** SOMME, MOYENNE, SI, RACINE, ARRONDI, ARRONDI.SUP, ENT, NB,
    ET, OU, SIERREUR. They are written back under the app's names.
24. **`name = …` gives a name,** in a block as on a page. With more than a name on the left
    (`a + b = c`), it is a test when every letter is known, a formula only written otherwise.
25. **Two readings that surprise are said,** in one grey line with its correction, never as an error. They stay Excel's:
    `sin(90)` is in radians ("90° for degrees"), and `100 + 10%` is 100.1 ("100 * (1 + 10%) adds 10 %").

### Units, beside the number and only if wanted

26. **The value is a number.** Its field takes the number alone. The unit has its own place beside it, empty
    and quiet until it is used, reached by Tab. `12 mm` typed in one go still works: "mm" goes to its place.
27. **A formula asks for none.** A plain number added to a value with a unit, or compared with it, takes the
    unit it is shown in: `10 + 5 kg` is 15 kg, `Width < 300` compares millimetres when Width is in mm.
    Whoever wants one after a number writes it as usual: `3 m/s`, `180 /min`. `per` is still read. A letter of the
    page wins over a unit of the same name, except in one written without a space (`3 m/s`). So does the letter of a
    plot: along a mass `m`, `9.81 m/s^2` is still gravity, and `5 m` is five times the mass. `2t/h`, without a space
    after the number, and `2 t/h` when `h` is a letter of the plot or a line, stay a division (2026-12-23).
28. **A unit never stops a formula by itself,** but for one case: two units that do not go together, both given on
    purpose (volts less ohms). It is still said, since it finds real mistakes, with "Calculate without units"
    beside it. When units cannot be followed (a power of 2/3, as in Manning's), the result is the
    number from the values in the SI's units, and takes the unit written beside it, or none.
29. **The result's unit** is in its own place too, found by itself, and can be changed or emptied.

### Formulas set as maths

30. **Set as on paper:** fractions, powers, roots, indices (`R_h`), Greek letters (`rho` or ρ), vectors
    (`vec(u)`), brackets as tall as what they hold, letters in italic, functions upright.
31. **Two kinds.** A formula **calculates**, or is **only written**: it shows no result and no error. The app
    chooses, and the inspector's one switch changes it. A formula is only written when it holds a sign that
    has no value (item 33), or more than a name on the left with letters not known ("P + H + V²/2g = constant").
32. **While typing,** the line typed is as in Excel, and the formula set stands just above it and follows each
    key. A part still missing is a small empty square. A press on a part of the formula set puts the caret at
    its place in the line.
33. **What can be written without being calculated:** `vec hat dot grad div curl d/dx partial int lim`, a sum or
    a product with its bounds, `≈ → ⇒ ± ∞ ∈`, and words between double quotes. The list proposes them
    after the functions, each drawn as it will look.
34. **At rest, a box** shows its title when it has one, the formula set, then the result, large. The formula can be
    hidden in the inspector, to keep the result alone.
35. **In a text:** Alt+= puts a formula where the caret is, among the words. It is one piece of the text, in its
    size, and the line grows taller when needed. The text of a box, a note, a frame's description and a page's note
    take one. This is the user's second picture.
36. **Formulas in a text may calculate:** `The flow is` followed by `Q` shows the formula, the result, or both, chosen in the
    inspector. It is the same field as everywhere.
37. **Long formulas** make their block wider. Shift+Enter goes to a new line, aligned on the `=`. Past the
    width set by hand, the formula gets smaller, down to 60 %, then is cut with "…".
38. **Copied as text,** a formula is its typed line. Pasted into a field of this app, it is the same formula and reads
    the same things.
39. **Zoomed out,** it follows the texts: in HTML near, on the GPU further, a bar in the preview.
40. **A reader hears it in words** ("Q equals 1 over n, times A…"), and it is a formula for the keyboard too.

### The variables page

41. **It has three columns:** Name, Value, Note. The unit is beside the value. A formula is in the same column: typed there, with its
    result beside it. The column Result goes: J2.
42. **The columns have the width of what they hold.** A name is never broken in two; Note takes what is left
    and goes under the line when the page is narrow. Their edges are dragged, double-pressed to fit.
43. **One outline** around the cell being used, not three. Ranges, copies and fields write numbers the same
    way.
44. **`=` in Value** starts a formula there: no need to go to another column.

### The rectangle: a title and one content

46. **Any box may have a title and has one content,** a text or a formula: a content typed with `=` first is a
    formula, any other a text. Adding or taking out the `=` goes from one to the other. `'=` first writes a text
    that starts with `=`. For both at once, a formula goes in a text (item 35). Frames, notes, ellipses and diamonds
    follow the same rule; a frame's title is the one it has.
47. **The title is the name in the formulas,** always optional. Two boxes with one title are told apart by their
    value in the list. A double click on the content opens the content, as today; one on the title opens
    the title. A box selected without a title shows a small "+ Title" over it, and the inspector has the
    field. Renamed, the formulas follow. In a formula Enter ends; in a text it goes to the line, as today.

### Each thing in its place

48. **A variables page holds what is settled:** constants, sizes, colours, texts. It is offered in three
    sections, Constants, Sizes and Colours, and takes others. `rho = 1000 kg/m³` or `Alert = #b42318` in the field
    at a section's end is the whole gesture: the kind is read from what is typed, and never asked.
49. **A whiteboard holds what is tried.** A value or a formula made there stays there: no page is asked for, and it is not listed on a variables
    page. Its formulas read the constants by their name alone, `E`, without the page's, when one page only has it.
50. **A press on a value shows its slider** under the box, and all that reads it follows the hand: results,
    tests, and the sizes linked to it (`formulas.md`, item 25). It goes from 0 to twice the value, rounded, until other ends are typed
    at its sides. One drag is one Ctrl+Z. It shows when one value is selected alone, not for a text, nor for a value
    a formula gives.
51. **From one place to the other in one command.** "Make it a constant" on a box puts its line on the variables page; the box goes on
    showing it. "Put on the whiteboard" on a line or a section makes boxes that show them, the values on the left and the formulas on
    the right: the lines stay on their page, and a value changed in one place is changed in the other. "Move to the
    whiteboard" takes them off their page. The names are kept, and every formula with them.
52. **What is seldom used is out of the way, not gone.** The inspector of a value or a formula shows title, content, unit. Under
    one closed line, "More": the tolerance, the test that watches, the parts shown, "Try a range",
    "Find a value", what it depends on and what uses it. One that is used shows by itself.
53. **The same for a page:** the cases, the calculations and the prefabs' section are in the menu of the page or the section, and show on the
    page only once used. A page made before with its formulas stays whole and goes on calculating.

### For the agents

45. The tools take what they take today, and write numbers with a point always. `formula` is read as in
    items 19 to 24; an answer gives the formula back as it was read, so that an agent sees a mistake.
    `edit_whiteboard` takes `formula` with `written: true` for one that is only written.

## Technical requirements and design

### Two readers

- **The forgiving reader** (`crates/applied-formulas/src/typed.rs`, new) takes what a person types, with the
  names known and the PC's decimal sign, and gives the same tree as today's. **The strict reader** stays for
  what is stored. So no formula kept changes its meaning.
- **A formula is stored as today,** with ids and a point: a board made on a French PC reads the same on an
  English one. A box without a name is an id like any other.
- **It also answers where each part is** in the line typed: the colours, the underlined error, the caret put
  by a press, and the function the caret is in all come from it. The page's own reading of names
  (`formula-names.ts`, `cells.ts`) goes: two readings would disagree.

### Formulas set, in three steps

- **The layout is the engine's:** `crates/applied-formulas/src/layout.rs` (new, pure) turns the tree into
  placed letters and rules, for a size of 1, from a table of the font's widths. One layout, in Rust alone; the
  page never lays a formula out. The trial that answers each key carries it.
- **It is kept beside the brick** in a compact form, about 8 bytes a letter, and goes with the chunk only for the bricks that
  have one. `brick.text` keeps the typed line: the search, the copy and a reader use it.
- **Three painters draw the same boxes:** HTML elements, as each line of a rich text is one; the GPU's letters, whose atlas takes
  the new font, with the rules on its solid patch as an underline is; the server's thumbnails. The square root's sign and
  tall brackets are letters of the font stretched, the arrow of a vector a rule and a letter.
- **The font:** STIX Two Math (OFL), cut to the letters used, loaded with the first formula and not before.
  60 kB compressed at most.
- **Why not a library:** KaTeX and MathLive draw in HTML alone. A formula would vanish or change when the
  board is zoomed out and its texts go to the GPU, and in the thumbnails. MathML has the same limit.

### The field

- **An input on one line stays the browser's** (caret, undo, accents, input methods). Pieces are ranges kept
  beside the text and drawn under it, as the coloured names are today; an edit that touches one removes it whole.
- **The list** is one component in the top layer (the browser's popover), placed from the caret. It replaces `.vp-proposals`.
- **The order of the proposals** is found in the page, from names it already has: no request per letter.

### Boxes and arrows

- **The title is the line's name** for a box that is a value or a formula, and one column more on the others
  (`brick.title`), empty for nearly all. It is drawn as a first line in bold by the three painters.
- **A slider's drag** asks for trials as the one of the inspector does today, at most one under way, and writes once, when released.
- **A box becomes a line only when a formula reads it.** Until then it is a text and costs nothing: no board
  is scanned. The press, or the arrow, asks the server to read its text. It stays a plain box to the eye.
- **Its text is the value's place:** the text edited is read again in the same change. Text that is no longer a number
  leaves "Waits for a number" on what read it.

### Storing

- `variable` gains `written` (only written) and may be without a name; a value may be empty, "to fill".
- `brick_formula` gains the layout and whether its name is shown. A formula in a text is a row of
  `text_formula` (brick, place, line), and one letter reserved for it stands in the text (U+FFFC).
- The chunk's format gains one optional part, with its fixtures in both languages.

### What happens to the formulas made before

- **Their results do not change:** the strict reader still reads them. One exception, wanted: those refused
  for a plain number beside a unit, or for a power of a unit, now have a result.
- **They are set as maths** at the first opening after the update, in one pass. A block keeps its size, and the formula gets smaller if it must.
- **The pages made before are not sorted again:** their formulas stay on them, and "Put on the whiteboard" is the
  user's choice, a section at a time.
- **"Block 1" names** that nobody changed and no other formula reads are no longer shown.
- **Texts stay texts:** a box that says "12" changes only when a formula reads it. A text that starts with "="
  stays one.

### Performance, to be measured

- **A key typed:** the trial, the reading and the layout answered within 8 ms over 1 000 lines, as today.
- **The list** opens within one frame with 20 000 names.
- **A board of 1 000 000 bricks with 10 000 formulas set:** no figure of the baseline moves beyond its tolerance.
- **A slider dragged on a whiteboard** with 100 formulas that follow, on a board of 1 000 000 bricks: every frame under 33 ms.
- **100 formulas on the screen,** panned, zoomed and dragged: 16.7 ms a frame at the median, under 1 % dropped. The limit of
  HTML texts counts a formula by its elements, not as one text.
- **A board without a formula:** not a byte more in its chunks, no font loaded, the first script larger by
  2 kB at most.
- All of it beside other programs running, as the app is used.

## Steps

Each is merged once it is done and tried by the user.

| Step | What                                                                             | Items                             |
| ---- | -------------------------------------------------------------------------------- | --------------------------------- |
| 1    | Stop the pain: the field and its list, the forgiving reading, nothing typed lost | 1 to 8, 17 to 25                  |
| 2    | The box: title and content, pointing, numbers, arrows, units beside, the slider  | 9 to 15, 26 to 29, 46, 47, 49, 50 |
| 3    | The variables page for constants and tokens, and what is seldom used put away    | 41 to 44, 48, 51 to 53            |
| 4    | Formulas set as maths, those only written, letters to fill                       | 16, 30 to 34, 37 to 40            |
| 5    | Formulas in a text                                                               | 35, 36                            |

Item 45 comes with steps 1 and 4. Between steps 1 and 4, a formula shows its typed line as it does today, with the products it
understood written out (`2 * pi`), so that a reading is never hidden.

## Tests and benchmark

- **Engine:** every row of "What was found" that concerns reading; each rule of 18 to 25 with both decimal
  signs; a thousand random formulas written, read and written the same; those of the gallery give the same results
  before and after.
- **Layout:** the boxes of twenty formulas, the three of the picture among them, kept as shared fixtures; none overlaps.
- **E2E, with real presses and keys:** use cases 1 to 10, each read again after a reload; the list wholly visible in
  the first row, the last, the field that adds a line, and a block at each corner of the window, checked by what is at
  its corners on the screen and not by its presence in the document.
- **Pictures:** the three formulas in HTML, on the GPU and in a thumbnail, side by side.
- **Bench:** the figures above; `pnpm bench` whole at steps 2, 4 and 5.

## Acceptance criteria

1. **The user does use cases 1, 3, 4 and 8 alone,** without being told how, and says they are pleasant. No step
   ends without it being tried by hand in the desktop app.
2. `12 * 3` from two boxes takes 5 actions: `=`, a press, `*`, a press, Enter. With the arrows, 3: `=`, Tab, Enter.
3. The three formulas of the user's picture are typed on one line each in under 15 seconds, and look like the picture.
4. The list is never cut, at any place, down to a window of 1 024 × 700.
5. No line of "What was found" happens any more.
6. A page without units never shows one, nor a message about one.
7. What is typed is never lost, whatever is pressed.
8. A board made before gives the same results, and one without a formula draws the same pixels.
9. The tube of J1 is made from an empty whiteboard in under 2 minutes, the variables page opened for E alone, and no
   inspector opened.
10. `pnpm check:full` passes, and the bench against its baseline.

## Out of scope

- **Cells with addresses** (`B7`), a grid of them, and filling down. Things are pressed, and have names when wanted.
- **Solving on paper:** derivatives, integrals and vectors are written, not calculated. Finding a value stays
  as it is.
- **Writing directly inside the formula set,** as in Word: see question 1.
- **Matrices, chemistry, formulas drawn by hand,** and a library of ready formulas.

## Open questions

Each has a recommended answer, taken unless the user says otherwise.

1. **Type on a line, or inside the formula set?** On a line, with the formula set above it as it is typed: it
   is Excel's way, and the fastest for who knows the keys. Inside, as Word and Desmos do, a fraction is filled box by box: easier to find, slower to
   type, and much longer to build well. **Recommended:** the line first, a press on the formula set
   placing the caret. Judged again after step 4.
2. **Does a product without a space hold tighter than `/`?** `V^2/2g` is then read as on paper. Excel
   has no such product, and some calculators read it the other way. **Recommended:** yes, as the fraction shows it.
3. **Keep refusing volts less ohms?** **Recommended:** yes, for those who gave both units, with "Calculate
   without units" beside it. Nobody else meets it.
4. **Letters not known: lines to fill at once, or after asking?** **Recommended:** at once. Ctrl+Z
   takes them back, and "Only written" removes them.
5. **LaTeX pasted from an AI's answer or a course?** On 2026-12-13 the user refused importing other formats.
   But `\frac{1}{n}` pasted is the fastest way to bring formulas in. **Recommended:** not in these steps; the user
   decides whether this one counts as an import.
6. **Percentages as in Excel** (`100 + 10%` is 100.1) **or as on a calculator** (110)? **Recommended:** Excel's, with
   the grey line of item 25.
7. **Do formulas leave the variables page?** Those between tokens (`gap = unit * 2`) need to be there. **Recommended:** the page
   takes any formula, but nothing leads there: those that are tried are made on the whiteboard.
8. **The slider under the box at each press on a value?** **Recommended:** yes, as it is what the whiteboard is for. It is
   left out when several boxes are selected or one is dragged.

## Validation

On 2026-12-19 the user chose I1 (a title and one content), and asked for each thing in its place: constants and
tokens on the variables page, what is tried on the whiteboard. Items 46 to 53 answer that. The
whole was approved the same day ("Oui, commence"), step 1 first.

## As built

### Step 1 (2026-12-19)

- **The forgiving reader** is `crates/applied-formulas/src/typed.rs`; what is stored is read by the strict one, as
  before. A thousand random formulas typed again are read the same by both.
- **A single letter keeps its capitals** (item 21): with `D` made and `d` not yet, `D^4 - d^4` would have been 0. Only
  longer names, and `pi`, are found whatever their capitals.
- **The decimal sign** (item 18): the front turns the PC's comma into a point before sending, letter for letter. **Numbers
  are still shown with a point:** writing them with the PC's own sign comes with step 2, beside the units.
- **Units typed as today:** `3 m/s` and the rest of items 26 to 29 are step 2's.
- **The list** (item 2) looks inside the names from the second letter only, and a word of 3 letters or more after a number
  shows names that Tab does not take, as it may be a unit. The arrows' values come first from step 2 on (item 14).
- **A wrong name** (item 17) has the one it looks like proposed in the list itself, 1 s after the last key.
- **A reload keeps** (item 5) a block or a cell being typed as it stands, sent as the page goes; the field that adds a line
  has its text back. A block made less than about 0.1 s before a reload, not saved itself yet, is the one thing lost.
- **An arrow's label** is changed in the same field as a block, over the arrow: Escape now gives a formula up there too.
- **Enter in a cell** goes to the line below, and a first key typed over a cell is no longer replaced by the second one
  (an older fault, found by the tests).
- **Not measured with the bench.** The list finds a name among 20 000 in under 50 ms in the unit tests, not one frame.

### Step 2 (2026-12-19)

- **A box without a name is one piece of the formula** (items 12 and 13): its id in signs no one sees, then what it shows.
  The text is the same string in the field, on its way to the server and in the clipboard
  (`crates/applied-formulas/src/lex.rs`, `apps/web/src/board/formula-pieces.ts`). None of these signs is one that a
  trim takes off. **A name typed letter by letter stays letters:** only a value pressed or pointed at, without a name or with
  one that others have, goes whole under Backspace.
- **A box is read once something reads it** (item 13). It becomes a line then, its text still its own: `boxes.rs` reads the number
  from the text at each change. So "12" in a diagram costs nothing until it is pressed. What reads a box is asked for again as soon as
  it is saved, not at the next look at the board, 2 s later.
  What is tried as the box is pressed waits for that reading, which the press asks for after it wrote the formula (2026-12-20).
- **The arrow keys** (items 10 and 14): when arrows bring values, ↑ and ↓ choose in the list, and ← and → point. Elsewhere the
  four point. They move the caret again once something is typed after what they wrote.
- **`Area = 12 * 3`** typed as a text (item 15) is tried when the text is closed: it becomes a formula if it can be
  calculated, and stays a text if not.
- **A value without a title is not in the lists,** "Shows" among them, where "12" would say nothing: it is pressed, pointed at, or
  brought by an arrow.
- **The slider** (item 50) shows for a value something has read, as another is only a text. It stands under the box's size and
  handles. The ends typed are kept while the page is open, not on the board.
- **The result's unit** (item 29), emptied, goes back to the one found by itself.
- **The PC's decimal sign** (item 18) is what numbers are written with everywhere, in the boxes too: the board takes that of the
  PC that opens it. The server's answers, the stored formulas and the agents' tools keep the point.
- **"Calculate without units"** (item 28) is kept with the line, and "Without units ✕" takes it back.
- **A variables page keeps its Result column** until step 3 (item 41): the pointing, the colours and the unit's place are there.
- **Not measured with the bench.**

### Step 3 (2026-12-19)

- **The result is in the Value cell** (item 41), beside its formula, also while it is typed. The columns have no heads: what each one
  holds shows by itself. A page with cases keeps its heads and its layout, a column a case.
- **The widths** (item 42) are `apps/web/src/ui/variables-page/column-widths.ts`, the same for every section of a page: those of the
  longest name and value, up to two fifths and half of the table. Past that a name ends with "…" and is whole on hover, and a formula
  goes to a second line. The widths dragged are kept in the browser, by page, not on the board.
- **Constants, Sizes and Colours** (item 48) are only offered on a page without any section: its first line makes the three. A page
  that has sections is left as it is. A line typed there is named `Sizes/large` whole, and is still read as `large`.
- **"Make it a constant"** (item 51) is in the board's right-click menu and in the inspector, for one value or several. It goes to the
  variables page opened last, in its section Constants. A box without a title is asked for one first: a constant is read by its name.
  It replaces "Kept on".
- **"Put on the whiteboard"** is in the menus of the page, of a section and of the lines selected, and in the inspector. The lines are
  in hand, the whiteboard shown last opens, and one press places them, one step to undo. The lines were moved at first, which looked like a deletion: since 2026-12-19 they stay on their
  page, the boxes showing them, and "Move to the whiteboard", in the menus, moves them. Those of a calculation, of a copy
  and of a page with cases stay, as their page is where they are read; colours and text styles too.
- **"More"** (item 52) is one line in both inspectors, closed until it is opened, then as it was left. A tolerance given, the test
  that watches, a calculation's marks and its copies show by themselves. What is under it is not asked of the server while it is closed.
- **The menus** (item 53): "Compare cases" in the page's; the calculation, the prefabs, the name and the deletion in the section's. The
  buttons of the cases and of a calculation show once there is one.
- **Fixed on the way:** a message over the board was as high as the board, and "900 /min" had its unit drawn as a name.
  F2 right after Enter opened the box's text in place of its formula, until the server had answered.
- **Not measured with the bench.** The bench opens "More" itself to move the slider of "Try a range".

### Step 4 (2026-12-19)

- **The layout** (item 30) is made by the server, in `crates/applied-formulas/src/{paper,layout,font}.rs`: each letter and each rule at its
  place, for a size of 1. STIX Two Math, cut to the signs a formula may hold (`scripts/math-font.py`, 27 kB), draws it in the browser and on
  the GPU. Twenty formulas are kept as fixtures that both languages read.
- **Where it is kept:** in the rich text of the box, as a kind of line of its own that also holds what was typed. So there is no new part in a
  chunk, and no column in `brick_formula`. A variables page asks for its own with `GET /v1/variables/sets`.
- **The formulas made before** are set at the first opening. A block keeps its width, and may get taller, as a fraction is.
- **A long formula** (item 37) widens its block, then gets smaller, down to three fifths, then ends with "…". Shift+Enter shows as ⏎ in the
  field. The line break is lost when the formula goes out of the app as plain text.
- **Only written** (item 31) is what a formula with a vector, a gradient or an unfinished equality becomes by itself. The switch is in the
  inspector: first when it is on, under More when it is off.
- **Letters to fill** (item 16): a value to fill is kept as an empty one. The boxes are in a column on the formula's left, further left when
  something stands there. On a variables page they are lines above the formula. The letters of a block drawn for it are a second step of the
  history: one Ctrl+Z takes them back, another takes the block. Typed as a text, `Q = 1/n A…` becomes a formula when all it reads is
  single letters or Greek names; words stay a sentence.
- **The signs** (item 33) are in the same list as the functions, from two letters on, each drawn at the right of its row.
- **`(partial^2 u)/(partial x^2)`** after a factor keeps its brackets: the typed line does not say they are only there to group.
- **The agents** (item 45) give `written: true`, or `value: ""` for a value the person will fill. Each answer holds `formulas`, as they were read.
  A name nobody has made stays an error for them: no box is made.
- **The first script** had grown since the variables pages, most of it at steps 2 and 3. What points, tries, fills and names now comes when it
  is used (`block-pointing.ts`, `block-trials.ts`, `block-boxes.ts`, `box-titles.ts`, `line-actions.ts`, `line-lookups.ts`): 443.4 kB by the
  bench's measure, 2.5 kB less than at step 3, but 3.4 kB more than before the variables pages where 2 are allowed.
- **Measured:** a key typed on a page of 1 000 lines, read, tried and laid out, is answered in 4.5 ms. On a million bricks of which 10 000 are
  formulas, 90 of them on the screen: 5.6 ms a frame when panning, zooming, and dragging 100, with 0 to 2 frames of about 1 800 over 33 ms (a
  scenario of the bench).
- **Left as it was before this step:** the slider at the end of 1 000 chained lines loses 2 to 6 frames of about 1 760, one after it was let go and
  one every two seconds. The front of step 3 does the same, on the same server.

### Step 5 (2026-12-20)

- **Where it is kept** (item 35): in the rich text itself, as a run that holds its number, the formula laid out and what was typed. Its line is an
  ordinary line of the page, made when a text holds the run, taken away when none does, and given back by an undo (`text_formula`,
  `text_formulas.rs`). It is not drawn apart: the text's own chunk carries it.
- **Alt+=** opens the field of a box under the caret's line, without a title. What is typed before its code has come is kept. Pressed on a
  formula, or with Alt+= beside it, the same formula is written again; Escape leaves it. Words selected are taken as the formula.
- **What shows** (item 36): the formula and its result. A value alone shows as it was typed. The inspector has a section "In the text" with a
  line for each formula: Formula, Result, Only written.
- **No box to fill in a sentence:** letters nobody has made leave the formula only written, and nothing is said to be wrong. A name
  another page has is given again there, where a box would make a test of it: "Q = V S" in a sentence is meant as Q.
- **The field of a text that holds a formula** is an editable element, not a textarea, with its own undo (`run-field.ts`). The texts without one keep the
  textarea, and load none of this.
- **Copied** (item 38): pasted in a text of this app, it reads the same things; pasted in a formula's field, it is its typed line.
- **Not done:** a frame's description and a page's note do not exist in the app, so only the texts of boxes, notes and free texts take one.
  The agents read a text's formulas as they were typed, and have no way yet to write one.
- **Tested** by `text_formulas.rs` and `formula-texts.spec.ts`; the gallery's page "Formulas, as on paper" has a sentence and a note.
- **The first script** had grown to 6.4 kB more than before the variables pages. The stats panel, which only `?stats` shows, and the colour picker
  now come when they are asked for: 1.8 kB more, under the 2 allowed.
- **Measured** against `dev` without this step, the same scenarios twice each in turn on the same busy PC (2026-12-20): nothing slower. On a
  calmer PC, half an hour later, every time is back at the bench's baseline: 1 000 000 bricks and 100 000 arrows open in 736 ms, 5.6 ms a frame
  around them. The slower figures of the days before were the PC's load.
