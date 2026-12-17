# Handoff, 2026-12-18: formulas, step 2 (the variables pages)

Where the work stands once `feature/formulas` is merged into `dev`, what is left, and how to take it
up on another PC.

## Taking it up on another PC

1. `git fetch && git checkout dev && git pull`.
2. `pnpm install`, then `pnpm bootstrap` (it writes `.env` from `.env.example` when there is none).
3. `pnpm dev` (front http://localhost:4311, API :4310, board `boards/dev.db`). To see the gallery,
   `pnpm seed --kind diagrams` (it erases the dev board).
4. A fresh checkout needs `@applied/contracts` and `@applied/web` built once before `pnpm check`
   passes whole: the e2e typecheck reads the contracts' `dist`, the desktop crate reads
   `apps/web/dist`. `pnpm build` (or the first `pnpm check:full`) does it.
5. The two specs: `docs/specs/formulas.md` and `docs/specs/variables-pages.md`, both approved on
   2026-12-17. The design chosen: https://claude.ai/artifact/9gzXCEzVkAspNUKAGmNRzM, artboards
   "Elec", "Meca", "Design", "Theoremes" ("B, deuxième tour"), G2 (cases) and G3 (find a value).

## What is merged

`dev` now holds `feature/vp-joins` (variables, prefabs and Play, with their corrections) and
`feature/formulas`:

- **Step 1 of `formulas.md`, the engine** (`crates/applied-formulas`): reading, units, names,
  the lines calculated, the tests, the faults in words. 40 tests.
- **Step 2, the server** (`crates/applied-server/src/lines.rs`, `variables.rs`, migration
  `20270208000000_variables_pages.sql`):
  - a page has a kind (whiteboard or variables); a variable has a home page and a section there,
    its whole name still "Section/Line", unique on its page;
  - a line takes a value with its unit, a formula or a test; formulas are kept with ids, the
    names found later bound when their line is made; every write recalculates, and a formula's
    result is written on the bricks that follow it;
  - `POST /v1/variables/trial`, `POST /v1/variables/curve`, `GET /v1/pages/{id}/uses`,
    `GET /v1/variables/{id}/bricks` (with the counts by page);
  - the variables of before go to one page "Variables" at the top of the tree, their groups
    sections; a project without any gets none;
  - a variables page deleted takes its sections, lines and links, given back by the undo;
  - the agents' `set_variables` must name its page (refused with the list otherwise);
    `create_page` takes `kind: "variables"`; the gallery's product has its own "Design tokens"
    subpage;
  - measured (release): 1 000 chained lines made in 124 ms, a change recalculated in 35 ms.
- **Step 2, the front**, built in three lanes then merged:
  - **The page** (`ui/variables-page/variables-page.tsx`, `formula-field.tsx`, `cells.ts`,
    `board/lines.ts`): sections as tables (Name, Value or formula, Result, Note), the field at the
    end of a section with names and functions proposed, the keys of a spreadsheet, copy and paste
    as text, notes, drag to order and to move a line, sections added, renamed and deleted, a
    value tried as it is typed, each change one step of the history. Lazy-loaded.
  - **The inspector** (`line-inspector.tsx`, `try-range.tsx`, `case-grid.tsx`, `line-deps.ts`):
    the formula with its names as links, the result, Try a range (200 points from the server, the
    limit dashed, the point, the slider as a trial while dragged and one step on release), a test
    over a range as a grid with crosses, Depends on, Used by by page.
  - **The shell** (`board/variables-home.ts`, `page-tree.tsx`, `tree-icons.tsx`,
    `colours-section.tsx`): "Variables" in the New page menu with its icon; the Variables panel
    is gone, its entries open the variables page last used or offer to make one; "Make it a
    variable" names its page; deleting a page whose lines are used asks first and offers to move
    them.
- Changes of the engine made by the inspector's lane: a test over a range checks every case
  (still bounded by its steps), and keeps the failing ones (the first 1 000); a result's `fails`
  is a list, with `from`, `first` and `letter`. Each line's JSON carries `reads`.

## What is left of step 2

In the order I would take them:

1. **Look at it in the real app**, as a person does (no `?stats`): make a variables page from the
   tree, type the four use cases of the spec (LED and filter, the arm, the theorems, a design
   system), undo, reload. The three lanes were only seen through their e2e specs; the inspector
   was never seen mounted in the page.
2. **Long pages:** every line is in the document. The spec asks that only those in view be, and
   that a page of 1 000 lines open within 200 ms. Not measured yet.
3. **The board's engine** keeps drawing under a variables page; the spec asks that it sleep.
4. **Used by** in the page selects the objects of the current page only
   (`engine.variables.selectUsing`); it should open their page and select them there.
5. **Try a range** is only offered for a number with a formula; a given value and a test should
   have it too. "Check this page" (design) is not built.
6. **Measures the spec asks for:** the slider with its curve on 1 000 lines (no frame over
   33 ms), and a whiteboard's first script not larger by more than 2 kB. Then the bench
   (`pnpm bench`, Edge window visible: tell the user first), and `pnpm bench:baseline` once the
   figures are accepted.
7. **As built** sections of both specs: the `variable_read` table was not made (the graph in
   memory answers both ways); the whole name "Section/Line" kept in `variable.name`; the engine's
   changes above; the gallery's "Design tokens" page.
8. **Known, not fixed** (from the lanes):
   - a variable made with no page chosen: undo leaves the page the server made;
   - after a reload that opened a variables page, Ctrl+Z once undid a rename but not the page's
     creation; not seen when made from a whiteboard. Cause unknown;
   - from before: no bake after an outside reseed; the agents' undo of links; an original deleted
     then undone loses its prefab.
9. **Open question for the user:** should the Prefab section be Advanced-only too?

## The next steps of the plan

From `formulas.md` and `variables-pages.md`:

- **Step 3 of `formulas.md` / step 2 of `variables-pages.md`:** a section that shows prefabs
  (item 14), then the calculations: a section made a calculation, placed on a whiteboard or a
  page, its copies listed in Used by (items 22, 23; `formulas.md` items 27 to 29).
- **Step 4 / step 3:** the cases side by side (items 20, 21), Find a value and the tolerances
  (item 10; `formulas.md` items 35 to 37).
- Then, from the order of 2026-12-17: the V1 optimisation pass, then the other specialised pages
  (database, notes, API, design system).

## Branches

- `feature/vp-joins` and `feature/formulas` are merged into `dev`; the lanes
  `lane/variables-page`, `lane/line-inspector` and `lane/variables-shell` are in it too and may
  be deleted.
- Nothing is on `main`: a release is made only when the user asks.
