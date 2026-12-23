# Variables pages: values and formulas in a list, for any subject

- **Status:** Approved on 2026-12-17. Built, steps 1 to 3, by 2026-12-19 (see "As built").
- **Depends on:** the formulas (`formulas.md`, step 1), approved with this one; the variables and prefabs
  (`variables-and-prefabs.md`) and the pages' tree (`page-tree.md`), built.
- **Place in the plan:** step 2 of the order given in `formulas.md`. The first of the specialised pages.
- **Design:** https://claude.ai/artifact/9gzXCEzVkAspNUKAGmNRzM, "B, deuxième tour" (electronics, mechanics,
  theorems, design), chosen on 2026-12-17; G2 (cases) and G3 (find a value) for the additions.

## Objective

A project's values are in a panel that lists colours and sizes. But a person also wants to size a resistor,
check a drone's arm or try a theorem, and keep that beside the drawing it belongs to.

A **variables page** is a page of the project that holds lines: a value, a formula or a test, each with a
name and a note. A design system is one use of it among others. There are as many such pages as wanted, so
that each subject has its own.

## Use cases

1. **Electronics:** "LED and filter" holds the supply, the LED, and the resistor they ask for. C goes from
   10 to 40 nF: the gain falls under 0.7 and its test turns red.
2. **Mechanics:** "Arm" answers "is a 10 mm tube enough?". The slider of L goes up to 300 mm, past the point
   where the bend crosses its limit on the curve.
3. **Theorems:** Pythagoras on one triangle, Euler's primes on fifty numbers, the first that fails shown.
4. **A design system:** the folder "Design" has on top a page with the colours, light and dark, the sizes
   calculated from one unit, the text styles and the prefabs.
5. **Three tubes compared:** light, middle and strong, side by side, with what holds and what does not.
6. **A colour made from an object:** "Make it a variable" puts it in the page last used, named in the
   menu, so that nothing is ever unsorted.

## Key functionality

### The page

1. **New page offers "Variables"** beside Whiteboard and Folder, with its own icon in the tree. A project
   has none until one is made, and may have as many as wanted, anywhere in the tree.
2. **The page is sections of lines.** Each section has a title and four columns: Name, Value or formula,
   Result, Note. Sections and lines are put in order by a drag, and a line goes to another section or page
   the same way.
3. **What differs by sight:** a given value is in a box with its unit beside; a formula is text, its names in
   blue; a result is bold; a test is True or False on green or red.
4. **Adding a line:** the field at the end of each section takes `tau = Rf * C`, `C = 10 nF`, or a test
   alone. The names and functions that fit are proposed. Enter adds it and stays in the field.
5. **The keyboard goes as in a spreadsheet:** arrows between the cells, Enter to change one, Tab to the
   next, Escape to give up. Several lines are copied and pasted; pasted as text elsewhere, they are
   readable.
6. **Notes** are a line of text, for "red LED" or "to confirm with the supplier".

### The inspector

7. **With a line selected:** its formula and result, then "Try a range", "Depends on" and "Used by". A press
   on a name goes to it.
8. **Try a range:** the curve of the result against one of the values it depends on, chosen in a list, with
   the point where it stands now and the limit of the test that reads it, dashed. The slider changes the
   value, for true, and everything follows.
9. **A test over a range** shows a grid, one square a case, the false ones marked by their colour and by a
   cross. A press on one says its case.
10. **Find a value** and the **tolerances** are there too (`formulas.md`, items 35 to 37).
11. **Used by** names the pages and counts the objects, of every page; a press selects them on their page.

### The colours, the texts and the prefabs

12. **A line may be a colour or a text style,** with what they have today: the light and dark values, the
    font, the weight, the size and the line height. A colour's line shows its two swatches.
13. **A number drives sizes as today:** `gap = unit * 2` linked to a frame's gap follows `unit`.
14. **A section may show prefabs:** their pictures, by group. Their originals stay on their whiteboards: a
    press goes there. "Place" puts a copy in the hand for the next whiteboard.
15. **The Variables panel goes:** its two entries open the variables page last used, or offer to make one. The
    inspector's "Colours" section stays as it is. (Since 2026-12-20 one entry is left, the inspector's "All
    variables…": the project menu's went, the pages being in the tree.)

### A home for each variable

16. **A variable is made in a variables page.** From an object, the menu "Make it a variable" names the page
    it goes to, the last used, and lets another be chosen. With none in the project, it makes one, named
    "Variables", and says so.
17. **An agent must name the page.** Without it, the tool refuses and lists the pages there are.
18. **Deleting a page that holds lines in use** says how many objects and formulas use them, and offers to
    move them to another page. Deleted all the same, the objects keep their last values, as today. Undo
    gives the page back with its links.
19. **The variables of a project made before** go to one page, "Variables", at the top of the tree; each
    group becomes a section. Nothing changes on the boards. A project without any gets no page.

### Cases side by side

20. **A page may have cases** (up to 8): "Add a case" turns the columns Value and Result into one column a
    case, named. A value is the same in all cases until it is changed in one.
21. **Each formula and test is calculated in every case.** A press on a case makes it the one in use: the
    rest of the project reads that one. Deleting a case asks when its values differ.

### Calculations

22. **A section may be a calculation** (`formulas.md`, items 27 to 29): its inputs, formulas and results are
    marked, and its title has the diamond of the prefabs. "Place" puts a copy on a whiteboard or in a page.
23. **Its copies are listed** in "Used by", each with its inputs. A copy on a variables page is a section
    folded to its inputs and results.

## Technical requirements and design

- **The page has a kind** (`page.kind`: whiteboard or variables), taken out by `whiteboard-1-0.md` and put
  back here in its simplest form. It keeps a region of the board as any page, left empty, so that the tree,
  the moves and the undo stay the same.
- **No engine on this page:** it is HTML, loaded when one is first opened, so that the first load of a
  whiteboard is not heavier. The board's engine sleeps meanwhile.
- **Tables:** `variable_section` (page, title, order, whether it is a calculation, or shows prefabs),
  `variable.section`, `variable.note`, `variable_case` (page, name, order, in use) and
  `variable_case_value` (case, line, value). The rest is in `formulas.md`.
- **Names:** "Brand/Main" becomes the line Main of the section Brand. The agents may still write
  `"$Brand/Main"`; when two pages have one, the answer asks which.
- **The curve** is 200 trials answered in one request, drawn in SVG. It uses the same engine as the page, so
  it cannot disagree with it.
- **Long pages:** only the lines in view are in the document.
- **Each change is a step of the history,** the project's one, as the panel's are today. A slider is one step
  from press to release.

### Performance, to be measured

- A page of 1 000 lines opens within 200 ms.
- A slider dragged on it, with its curve: no frame over 33 ms.
- The first script of a whiteboard: not larger by more than 2 kB.

## Steps

1. The page, its lines, the inspector, the colours and texts, the migration (items 1 to 13, 15 to 19). Find a
   value and the tolerances come in step 3.
2. The prefabs' section (14), then the calculations (22, 23), with step 4 of `formulas.md`.
3. The cases (20, 21), find a value and the tolerances (10), with step 5 of `formulas.md`.

## Tests and benchmark

- **Unit:** the field read as a value, a formula or a test; the keys between the cells.
- **Server:** the migration, with groups, page lists and two equal names; a page deleted, moved from and given
  back; the cases.
- **E2E:** use cases 1 to 6, each read again after a reload.
- **Bench:** the slider on 1 000 lines with its curve.

## Acceptance criteria

1. The four pages of the artboards are made by hand in the app, and give the same results.
2. No variable of a project is without a page, whoever made it: a person, an agent or the migration.
3. A board made before draws the same pixels after the migration.
4. Everything is reached by the keyboard; no state is told by its colour alone.
5. `pnpm check:full` passes, and the bench against its baseline.

## Out of scope

- **A table of data** (rows of parts, of people): a line is one value.
- **Import and export** of spreadsheets.
- **Curves placed on a whiteboard,** and those with several values at once.
- **A picture of the page** on its card in a whiteboard: its icon and title for now.

## Open questions, answered

Each takes its recommended answer.

1. **Does the Variables panel go?** Two places for the same list would differ. Recommended: yes, the page
   replaces it.
2. **Does a case belong to the page, or to a section?** Recommended: to the page, as its sections read one
   another.
3. **Where do the variables made before go?** One page, or one a group? Recommended: one, as a person sorts
   them better than a rule does.

## Validation

Approved by the user on 2026-12-17, with the recommended answers.

## As built

### Step 1 (items 1 to 13, 15 to 19)

- **Storage:** migration `20270208000000_variables_pages.sql` gives `page.kind`, `variable_section`,
  `variable.section`, `variable.note` and the variable's home page. The table `variable_read` of
  `formulas.md` was not made: the server keeps the lines' graph in memory (`lines.rs`), which answers
  both ways, what a line reads and what reads it.
- **Names:** a line's whole name stays "Section/Line" in `variable.name`, unique on its page, so that the
  agents and the bricks' links read it as before; the page shows the line's own part. The first section
  of a page has no title ("") and holds the lines with no group. Without a title it shows nothing, and
  "Add a title" on hover, rather than "Untitled section" beside "Section 2".
- **The page** (`ui/variables-page/`) is HTML, fetched while the board is idle when the project has a
  variables page, and loaded once (not `React.lazy`, which kept its fallback 300 ms). The board's engine
  sleeps under it (`board/frame-gate.ts`): no frame is drawn, the poll goes on, and the wake draws at
  once what changed meanwhile, the view and the selection as they were left.
- **Typing:** the field at the end of a section takes a line at once on Enter, shown "Adding…" until the
  server answers, the changes sent in turn, so lines typed fast are all kept, in order. A number typed
  alone over a value with a unit keeps the unit (40 over "10 nF" is 40 nF). A colour's cell takes
  "#2563EB / #60A5FA", the light value then the dark, and shows both when they differ.
- **Long pages:** only the rows in view are in the document (`cells.ts`, `rowsInView`); the cursor's row,
  the one being changed and the one dragged are drawn wherever they are. The table fits a 1 000 px
  window, with no horizontal scroll.
- **Refusals** are said in a notice that stays at the top of the page in view, in the server's words
  without the place it gives them ("variables[0]: input: …" reads "… is not a unit …").
- **The inspector,** beyond the spec:
  - Try a range is offered on a given value (what follows it, chosen in "Show") and on a test (its
    cases over the range as the grid of item 9). A test tried over a whole number with no unit, a count,
    is tried at whole numbers alone; a case that cannot be calculated is counted apart, never as false.
  - "Check this page", from the design, runs every test of the page and lists those false or not
    calculated, each a way to its line.
  - "Shown in": the unit a formula's result is shown in, typed and kept with the line. The engine names
    a unit from its dimensions alone, so a moment, F × L, came out in J; "N·m" typed there shows it in
    N·m, the curve too. Emptied, the engine chooses again.
  - Used by opens each page's objects, the view flown to them and they selected
    (`GET /v1/variables/{id}/bricks` gives each page's bricks and their box).
- **Text styles (item 12)** are made from a text: the Text section's style menu ends with "New style
  from this text", which makes a style of the texts' family, weight, size and line height in the
  variables page last used, and links them to it, as "Make it a variable" does for a colour. One step;
  its undo takes the style away. The page still does not type a style: it is changed in the inspector.
- **A home for each variable:** "Make it a variable" saved outside the history at first; now the
  variable, and the page "Variables" the server made for it (`createdPages`), are part of the colour's
  step. A page made from the tree is placed in the step of its making (`NewPageOptions.after`).
- **The tree:** a folder's menu offers "New whiteboard" and "New variables page". A folder is still made
  with a first whiteboard, as `page-tree-nesting.md` asks.
- **The gallery** (`pnpm seed --kind diagrams`) has a "Design tokens" page under its product, with
  colours light and dark that its boxes follow.
  Its folder "Features" (`gallery_features.rs`) holds what no other page shows: every setting, every
  action of Play, a card whose sizes follow numbers, and in "Calculations" the use cases 1 to 4, a
  factory and the faults in words.
- **Use cases 1 to 4** were typed by hand in the app on 2026-12-18 and read again after a reload; four
  defects found there were fixed (bf61257). Use cases 5 and 6: 6 is built; 5 waits for the cases
  (step 3).

### Measured

- A page of 1 000 lines opened from the tree, to the first frame with its rows (e2e, built front):
  187 ms the first time, 86 ms again. About 12 to 45 rows of 1 000 are in the document.
- The bench has the scenarios of the spec (`variables-slider`, `variables-open`, `lines-reach`, the
  first script), on a stand of its own (bench-lines, port 4326). Run in Edge on
  2026-12-19: a page of 1 000 lines opens in 21 ms, and the first script is 407 B larger than before
  (`formulas.md`, "Measured").

### The lines sent by what differs (2026-12-19)

- **The defect:** the slider dropped a frame every 2 s. The page made the description's ETag itself, of 5
  parts, and the server's had grown to 9: no poll was ever answered 304, and every open page read the whole
  description every 2 s, 3 MB on a project of 11 000 lines. The page now sends back the ETag it was given.
- **A 304 confirms the description** the page has, as of the time it was asked for: what waited for the next
  one (a list set aside for a change under way, the arrows' snapshot that failed) is settled by it.
- **The lines that differ:** a list of variables has a stamp, made of what it holds (`listed.rs`). A page
  names the one it has, with `X-Variables-Known` on the poll and `known` in a change, and is answered
  `variablesChanged` in place of `variables`. A line made, deleted or moved in the list, or a stamp the
  server does not remember, has the list sent whole.
- **An answer by what differs is never kept by the browser** (`no-store`): it has the whole description's ETag,
  and a page reloaded found it in the cache, with none of its lines.
- **A trial's results** are read when a row asks for them: a drag answers for 1 000 lines at each frame, of
  which the page shows a few dozen.
- **The columns' widths** measure only the texts that may widen them, by the sum of their letters' widths; and
  a save's lines are read in one task and shown in the next, so that a frame passes between the two.
- **The figures** are in `docs/bench/2026-12-20.md`, beside a blank page's: on the PC that measured them, with a
  game open, a page that only moves a square has frames over 33 ms about as often.
- **The names a formula may read** are listed when a formula is typed or pointed at (`once.ts`), no longer at
  each change of a line.

### Steps 2 and 3 (items 10, 14, 20 to 23)

- **The prefabs' section** is turned on from a section's head. A press on a prefab goes to its original;
  "Place" takes a copy in hand for the next whiteboard opened.
- **A calculation's copies** are listed in the inspector of its lines, each with its inputs. A copy on this
  page is folded to its inputs and its results; its steps are read in the original.
- **The cases** are in the page's head, one column each, the formula then under its line's name. A press
  puts a case in use, a double click renames it; the press waits 220 ms for the second one. Deleting a
  case asks only when its values differ. Undo gives a page's cases back whole.
- **The gallery** has "Recipes", "Three tubes" (use case 5) and "Parts never exact" in "Calculations", and the
  whiteboard "A factory that calculates".

### A line's whole name and its section (2026-12-23)

- **A line is always named by the section that holds it,** "Brand/Main" in Brand. Two ways broke it since step 1. A
  change with a name alone (an agent's `rename: "Primary"`) left the line in Brand without Brand's name; a "/" typed in
  a line's name ("in/out") made "Brand/in" look like its section. Renaming the section then failed on a development
  build, and elsewhere dropped what was before the "/", or failed when two lines came to one name.
- **Now** a name alone keeps its section, a name with another section's ("Screen/Main") moves the line there, and a
  "/" typed in a line's own name is refused in words, as it is for a block's or a section's.
- **A name says one section at most.** "Tokens/Brand/Main" made a section titled "Tokens/Brand", which no title typed
  can be: it is refused in words. A section of before with such a title keeps it, and is given back with it: deleting its
  page, or renaming it, could not be undone.
- **Held by** `quick_writes.rs`, which looks at every line's name after each change drawn by chance.
- **Proposed, not built: repairing projects of before.** A damaged line is one whose name's group is not its section's
  title. At opening, it would be renamed to its section's title and its own name, "Water/out", with a number when that
  name is taken ("Water/out 2"). What a rename had already dropped ("in" of "in/out") is not in the file any more and
  cannot be found again.
