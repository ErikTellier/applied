# The gallery, made again: one project that shows everything

- **Status:** Built on 2026-12-20. Asked the same day: "delete completement la gallery et rework la pour montrer du mieux
  possible toute les features de l'app". Brought up to date on 2026-12-23 with all that was built since ("update l'exemple
  pour montrer tout ce qu'il est possible de faire"): six pages added, one of them a dashboard; see "As built".
- **Depends on:** every built spec; the agents' tools (`mcp.md`, `mcp-visual-settings.md`), which draw it; the notebook
  (`notebook.md`); Play (`variables-and-prefabs.md`).

## Objective

One file that does three jobs: see everything the app can do, show it to someone and make them want it, and check that
each feature works. Today's has 43 pages grown one feature at a time: the shapes are on two pages, the looks on three, the
first page is a wall of empty cards, and nothing says what to look at or what to try.

## Use cases

1. The user opens the app in front of someone, presses Play, and the app presents itself in a few slides.
2. They open a real project, from a first sketch to its numbers, its screens and its plan, and go from page to page.
3. After a change of the code, they go down the check sheets: each sample says what to do and what should happen.
4. They look for a feature ("a row that wraps") and find it in one place, by its name, with the search.

## Key functionality

Each feature is explained in one place, its check sheet. The project uses the features without explaining them.

### Start here

1. **Welcome**: what the app is in one sentence, three large cards (the presentation, the project, the check sheets), and how
   to move. Opened first.
2. **The presentation**: seven slides played with Ctrl+Alt+P, each linked to the next with another transition: one file for a
   whole project; draw; arrange; calculate; prototype; a million objects; your turn.

### A project: Kestrel, a drone that inspects wind turbines

One made-up product, so that every page has a reason to be there, and the pages read one another.

3. **The idea**: pencil sketches, turned notes, pictures, a mind map (radial).
4. **The airframe**: the drone from above, with its dimensions; its sizes follow the numbers of the next page.
5. **Numbers** (variables): masses, battery, arm. Units, formulas, tests, notes, three tubes compared as cases.
6. **How long does it fly?**: the values tried, a slider, formulas set as on paper, arrows that carry values, a test that
   turns red. The page to move a slider on in front of someone.
   - **Test flights**: a dashboard. Thirty-two flights kept as lists, two propellers compared: five figures, their spread, what
     the wind takes away with a fit for each, how often, where a battery goes, the power by mass and wind as a surface, a
     sentence and a test. One slider, the wind up to which a flight counts, moves them all.
     Under it, **Flight log** (variables), the measures it reads.
7. **The assembly line**: one calculation written once and placed as several machines, each arrow carrying its flow.
8. **The control app**: five phones made of prefabs, played through: a list that scrolls under a fixed bar, a switch, a
   dialog, transitions. Under it, **Design tokens** (variables) and **The control app, at night** (the same on a Dark page).
9. **The system**: cloud services with their icons; page cards lead into one service, then into its table (three levels).
10. **Its data** (a database page): nine tables in three groups, with their enums; one tie whose foreign key was left out
    on purpose; what is planned, what is to be removed, and what each thing is for. Beside it, **The workshop's data**: the
    workshop's own database, on a page of its own, five tables in two groups, with no tie between the two.
    It also says what that database does and who may touch it: views, triggers, functions, roles and rules on rows.
11. **In flight**: the states of the drone and the decisions of a landing (layers, figures, labels on the arrows).
12. **The plan**: a board in columns, the team as a tree, what is late.
13. **The handbook**: a written page: titles, lists, links, highlights, formulas in the sentences.

### Every feature: the check sheets

Whiteboards of one look: a title, then groups of samples. A sample is the thing itself, its name, and, when there is something
to do, two short lines: **Try** and **You should see**.

14. **Shapes**: the fifteen shapes; corners, slant, points, turn, flip.
15. **Fills, strokes and effects**: colours, opacity, gradients, several fills, sides, styles, the four effects.
16. **Texts**: families, weights, sizes, spacing, case, alignments, lines at most, rich text, free text, notes.
17. **Arrows**: routes, the fourteen heads, labels, sides and free anchors, routes shaped by hand and around objects.
18. **Layouts**: column, row, wrap, grid with cells that span, tree, layers, radial; hug, fill, least and most; justify;
    absolute; pins; clip; a frame in a frame.
19. **Pictures, icons and pencil**: fit, crop, flip, picture fills; the icon sets; pens and highlighters.
20. **Prefabs**: an original and its copies, texts, hidden parts, variants and properties.
21. **Play**: every event, action and transition, scroll, fixed and sticky.
22. **Formulas on a whiteboard**: in boxes, among words, only written, letters to fill, on an arrow, a test; while typing: the
    drawing, the shapes, their names, the line as text, what a result offers; the values of a frame.
23. **Formulas on a page** (variables): units, tolerances, a range tried, a value found, sums and primes, the plain functions,
    angles and powers, the faults in words.
    - **Plots**: curves, what matters marked, letters as sliders, axes with units, going inside, points and lines; paths, polar,
      equations and regions; surfaces.
    - **Statistics**: a list and every word that sums it up, lists ordered and changed, histogram, box plots, bars, pie, two
      lists together.
    - **Fits, chance and tests**: the six fits and their R², the laws of chance, values drawn by chance, tests of hypotheses.
    - **Exact maths**: the same written otherwise, numbers kept exact, slopes, areas and limits, equations, complex numbers.
24. **By hand**: samples to move: guides and rulers, snapping, groups, lock, hide, order, align and distribute, quick connect,
    copy and paste of a look.
25. **Around the board**: what no drawing shows, as a list to go through: search, pages and folders, versions, undo, the
    page's settings, its layers, agents, files. Each with its keys. And a page's card, whose name is read from afar.

### Kept right by tests

26. A test fails when a shape, an arrow head, an effect, a layout, a route, a Play event, action or transition, or a font
    the agents' tools know is on no check sheet: a feature added later cannot be forgotten. Another fails when a function the
    formulas know is calculated on no page of the example.
27. Each page is opened by an e2e test: no error, no fault but those of the faults' group, no text cut by its box.
28. The presentation and the control app are played from the first screen to the last.

## Technical requirements and design

- Deleted: `gallery-features.json`, `gallery-looks.json`, `gallery-poc.json` (Northbound, its dark page and the looks) and the
  panels of `diagrams.rs`. The welcome page of a new project, which `project.rs` takes from that file, is kept, in a file of
  its own.
- The new one is drawn by the agents' tools as today (`gallery_steps.rs`), one JSON file a page in
  `crates/applied-server/src/gallery/`, so that a page is read and changed alone. What has no tool (pencil strokes, locks,
  groups, guides, variants) uses the server's functions, as today's steps do.
- Pictures are painted by the code (`gallery_photos.rs`), none is downloaded: turbines at dawn, a blade, a map, the drone.
- The fingerprint, `seed --kind diagrams` and `applied-server gallery` stay: an older gallery is replaced at the next start.
- No remarks: they were removed (`variables-and-prefabs.md`, step 7).

## Acceptance criteria

1. The app opens on Welcome; every page is reached from it by cards, without the tree.
2. Play on the presentation goes to its end with clicks alone.
3. Moving the slider of "How long does it fly?" changes the results, the arrows and the test.
4. A change of one colour in Design tokens changes both control apps.
5. No page shows the same thing as another; the three tests above pass.
6. The seed takes no longer than today's.

## Out of scope

- New features of the app: what is found broken or missing on the way is listed, and corrected only when asked.
- The gallery in other languages.

## Open questions

1. Northbound, the travel app, goes with the rest. Recommended: yes, the drone's control app takes its place, so that one
   project tells the whole story.
2. Is it also offered inside the app? Yes, asked by the user on 2026-12-20 once they had seen it: "Open the example", below.

## Validation

Approved by the user on 2026-12-20 ("Oui, construis"), and its look once they had seen six sheets ("Continue").

## As built

- 30 pages in three folders, about 2 170 objects, one JSON file each. Seeded in 5.2 s, against 7.1 s for the old one (release
  build, same PC).
- The sheets' "Try" were tried in the app, by hand or by a script, and several rewritten: a click on an object in a frame in a
  frame takes the inner frame, a double click goes one level in; many settings are only shown in Advanced (Ctrl+Shift+A),
  which Welcome and the sheets now say.
- The plan's cards are one object each, not frames: a card dropped over a card that is a frame went inside it.
- Faults shown on purpose: three lines of "Formulas on a page", and the letter not filled of "Formulas on a whiteboard".
- `crates/applied-server/tests/gallery.rs` holds tests 26 and the cut texts and faults of 27, and that cards lead to every page
  and no sentence is written twice; `apps/e2e/tests/board-gallery.spec.ts` opens every page and plays test 28.
- **"Open the example"**, in the project's menu of the desktop app (greyed in a browser): makes
  `Documents\Applied\Applied, the tour.applied` the first time, then opens it as the person left it. No file is written
  over: once a newer app draws another gallery, the new one is made beside, "Applied, the tour 2". It is made under another
  name until it is whole, so that an app closed meanwhile leaves no half example. Baked before it opens, as a new project is too, so that its first page is framed. Asked for while it is the one open, it goes
  back to its first page.
- Found on the way, not corrected: a double click on a value's box may open its title rather than its value; the card of a
  variables page says "Whiteboard"; moving an object nested two frames deep takes two double clicks first.

### Brought up to date, 2026-12-23

- 37 pages, about 2 520 objects: Test flights and Flight log in the project; Plots, Statistics, Fits, chance and tests, and
  Exact maths among the sheets, now sixteen. The surfaces went from "Formulas on a whiteboard" to Plots; what is met while
  typing took their place. Welcome, the presentation's fourth slide (a plot) and the last one follow.
- Each "Try" of the pages added or changed was done in the app by a script, at the zoom the page opens at.
- Play, and its key, are only there with every setting on (Ctrl+Shift+A). The example said Ctrl+Alt+P alone, which does
  nothing to someone who opens it for the first time: Welcome, the presentation, the control app and the sheet Play say both.
  Since `one-simple-app.md` (2026-12-25) there is one mode: they say Ctrl+Alt+P alone, and Ctrl+I for the settings.
- A step's box may say which parts of its line it shows (`shown`), and show a line of a variables page (`show`): no agents'
  tool does it, the server's own function does (`gallery_steps.rs`).
- Test 26 also reads every function of the formulas (`Func::names`), and an e2e test moves the dashboard's slider.
- **Seeded in 7.1, 7.4 and 10.8 s** (development build, a busy PC; 14.8 to 25 s in the same runs before), so near the 6.5 s of before the new pages: it had gone to 15.5 s, each
  formula written calculating every plot and surface again (`formulas.md`, "What a write says again"). About 4 s are the
  photos'. The pages are drawn in the tree's order but the first folder's, last: they show prefabs the others make.
- In Flight log, the winds carry their unit each, as `[1; 2] m/s` was not read; it is since the same day.
