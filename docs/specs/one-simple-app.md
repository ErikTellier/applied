# One simple app: write first, settings beside the object, and what was missing

- **Status:** Approved by the user on 2026-12-24 ("spec ok"), to be built all at once, as simply and as fast as possible.
- **Depends on:** `whiteboard-shell.md`, `layers-and-modes.md`, `quick-connect.md`, `rich-text.md`, `copy-paste.md`,
  `variables-and-prefabs.md` (Play), `variables-pages.md`, `database-diagram.md`, `mcp.md`, all built.
- **What it adds, plainly:** no new kind of page. The same app with fewer buttons; writing on the board makes the objects;
  a bar above each drawn screen (play here, start again, full screen, download); a small table, checkboxes, `@` links and
  pinned remarks on a whiteboard. **What goes away:** the Advanced mode, Play at the top, the count of what is wrong, the
  dock of the variables page.
- **Drawings:** the canvas https://claude.ai/artifact/MgUhB4wc52K2wTxLZsbtJA (page "À essayer" is played, "L'app" shows the
  whole app) and the design system https://claude.ai/artifact/Me9N8UkdoPVpU3F7uD4NWp.

## Objective

A project must be written down as fast as it is thought, and the app must stay as deep as it is today. Each kind of page
grew its own panels, keys and buttons; this step makes them one, then adds what a comparison with Claude's Design and
Whiteboard artifacts showed to be missing and useful.

The measure is speed: in the prototype, five linked boxes, a note, a value and two tables take 5 clicks.

## Use cases

1. **A project from nothing.** They name it, choose Software, and write: five linked boxes with Tab, a question, a value.
2. **A list they already have.** They paste ten lines from an email: ten boxes. They paste cells from a spreadsheet: a table.
3. **A prototype shown to someone.** They press the triangle above "Home", use it where it stands, start again, go full
   screen, then download it as a page that plays and send that file.
4. **A project followed.** The plan is a list of checkboxes, each leading to its page with `@`. A remark on a box asks a
   question; their agent answers it there.
5. **A rare setting.** They choose a box, press Ctrl+I, type "blur" in "Add a setting".

## Key functionality

### A. The same screen everywhere

1. **The top bar** holds Back, Undo, the path, the zoom and the panel's button. No Advanced, no Play, no count.
2. **The dock** has six tools: Select (V), Shape (R), Arrow (A), Text (T), Note (N), Everything else (/). The others keep
   their keys and are behind the last one; Hand is the space bar held.
3. **A database page** has the same six places, its own objects in them (a table, a relation, a type).
4. **A variables page has no dock.** It is a sheet: each section ends with an open line, `Propeller = 85 g` then Enter adds
   the value and opens the next line; pasted lines each become one.
5. **The object's bar** stands beside what is chosen, with three to five settings and "all its settings". It is the bar of
   `whiteboard-shell.md` §5, shortened, on every kind of page. Going over a colour shows it on the object; leaving puts it back.
6. **The panel** is closed until asked (Ctrl+I) and stays as it was left. It shows the settings that differ from the
   default and the few everyone uses, then one field, "Add a setting", that finds every other one.
7. **The Advanced mode is removed**, with what it kept in the browser. No setting is lost: each is reached by item 6.
8. **What is wrong** is a mark on the object, said in its panel. Typing "to check" in the search lists them all.

### B. Writing first

9. **A click on the empty board, with nothing chosen, opens a line to write in.** With something chosen, a click only
   unchooses, as today. A letter is a tool's key only while no line is open.
10. **The words say what it is:** a few words, a box; ending with `?`, a note; `x = y`, a value. A small row under the line
    changes the guess. On a database page the first line names a table, the next ones its columns, their types guessed.
11. **Tab** makes the next one on the right, linked, with the same look; **Enter** another below; **Esc** ends.
    A line left empty leaves nothing behind.
12. **Pasting:** several lines make one box each, laid out in a column, in one undo step; cells make a table (D). A text of
    several sentences stays one box, as today: a line is a box's when every line is under 80 characters.
13. **A new project** is named, then starts from Software, Object, Organisation or Nothing, with its pages ready.

### C. The bar above a drawn screen

14. It shows above a frame that is a screen: one with a device's size, or one that leads to another. At rest: its name and
    Play. Under the pointer, chosen or playing: everything below. It keeps its size at any zoom.
15. **Play here** plays the screen where it stands, in its frame, the rest of the board staying as it is. Stop, or Esc,
    puts the drawing back. A Play never changes the project, as today.
16. **Start again** shows once something was pressed, and puts the screen back as drawn.
17. **Full screen** goes on from the same place, on the whole display; Esc comes back to the board, still playing.
18. **Download** offers:

    | Choice                  | File   | What it is                                                                                            |
    | ----------------------- | ------ | ----------------------------------------------------------------------------------------------------- |
    | Picture                 | PNG    | the screen at its size                                                                                |
    | Picture, twice as sharp | PNG 2x | the same, twice as large                                                                              |
    | Page to print           | PDF    | one page of the screen's size, holding the sharp picture                                              |
    | Page that plays         | HTML   | one file, opened without applied: this screen and those it leads to, with their links, Back, overlays |
    | Every screen            | ZIP    | the sharp pictures of all the page's screens                                                          |

19. **More:** copy as a picture, copy the link, the project starts here, duplicate.
20. Ctrl+Alt+P plays the chosen screen. The Play button at the top and those of the inspector are removed; the links between
    screens stay in the panel.

### D. A small table

21. A table is **one object** of a whiteboard: rows and columns of short texts, the first row its head. Tab and the arrows go
    through the cells, Enter goes down, Tab in the last cell adds a row. A column is widened by its edge.
22. It has a fill by cell and an alignment by column. It has **no formulas, sort or filter**: that is the Table page, set
    aside on 2026-12-23.

### E. Text that links

23. **Checkboxes and numbered lists:** `[] ` and `1. ` at the start of a line. A press on the square ticks it, without editing.
24. **`@`** in any text of a board opens a list of pages, objects with a name and values. A page's name follows its
    renaming; a value shows what it is worth now. A press goes there. What was deleted shows struck through.
25. **A web address** is a link; a paste of an address over chosen words makes them one. Ctrl+press opens it in the browser.
26. **Copy the link** of an object, in its menu: pasted in a text of the project, it is an `@`.

### F. Remarks

27. **C** then a press pins a remark on an object or a place. It follows its object. It holds a thread; "Settled" hides it.
28. **The person's agent** reads the open remarks and answers through the MCP. applied has no AI inside: the answer comes
    when the person asks their agent. An answer says who wrote it.
29. Remarks are not in a Play nor in a download. The search lists them with "remarks".

### G. Tidying

30. **Tidy up** (menu, several chosen): puts them in rows and columns, at one gap, moving each as little as it can.
31. **Find and replace,** on this page or all of them, shows what will change, then does it in one undo step for each page.
32. **An eraser** (E) for pencil strokes only.
33. **The list of shortcuts** (Ctrl+/), written from the commands' own table, so it is never out of date.

## Technical requirements and design

- **The design system is the source.** Its tokens replace the shell's own values, and its pieces are the components of
  `apps/web/src/ui/`. The four panels of today (shape, database, variables, page) are drawn from them.
- **One table of settings:** each described once (name, words that find it, objects it applies to, default, control). The
  bar, the panel, "Add a setting" and Ctrl+K read it. `advanced.tsx` and `mode.ts` go.
- **Writing first** is pure logic, unit tested apart from PixiJS: a text and the kind of page in, objects out. It creates in
  one batch through the engine's creation path, as a quick connect does.
- **Play here** reuses the session of `play.ts`; only where it is drawn changes, the frame's box in place of the window.
- **Pictures** are drawn by the board's own renderer, off screen at the size asked, so a file shows what the board shows.
  Nothing is sent anywhere. The desktop app asks where to save, by its own dialog.
- **The page that plays** is made of the screens' sharp pictures with the links' places over them. A variant changed by a
  press and a frame that scrolls are not carried in this step; the menu says so when the screen uses one.
- **Data:** a new kind of brick for the table, its cells in one stored text; two tables for remarks and their answers; the
  `@`, the links and the checkboxes in the text's own form (`rich-text.md`). Each is a migration that keeps existing files.
- **Agents (MCP):** every addition has its tool in the same step: a table, checkboxes, `@`, remarks (list, answer, settle).
- **Performance:** nothing allocated per frame. The object's bar and the screens' bars are placed when the view or the
  selection changes; screens' bars only for those in sight, thirty at most. Tables and `@` are drawn as the other texts are.
  Panels and menus load on first use, so the first script does not grow.

## How it is built

Three lanes at most run together. The user asked for all of it in parallel, so steps 1, 2 and 3 start together, and 4 to 7
each as soon as a lane ends. Each lane keeps its logic in files of its own and touches the shared ones (`board-engine.ts`,
`board-page.tsx`) by a few lines, so that they join easily.

| Step | What                                                        |
| ---- | ----------------------------------------------------------- |
| 1    | Design system in the code, one table of settings (A 1 to 8) |
| 2    | Writing first, pasted lists (B)                             |
| 3    | The screens' bar, Play here, downloads (C)                  |
| 4    | Text that links (E)                                         |
| 5    | The small table and pasted cells (D)                        |
| 6    | Remarks (F)                                                 |
| 7    | Tidying (G)                                                 |

## Acceptance criteria

1. The scenario of the prototype (five linked boxes, a note, a value, two tables of the same columns) is played in the real
   app in at most 5 clicks.
2. No page shows Advanced, a Play button at the top or a count of what is wrong; a variables page shows no dock.
3. Every setting the Advanced mode showed is found by its name in "Add a setting": a test goes through the whole table.
4. Ten pasted lines make ten boxes, and one Ctrl+Z takes them all away. Pasted cells make a table with the same cells.
5. A screen plays in its frame, starts again, goes full screen and back at the same place; the project is unchanged after.
6. The five downloads open: the pictures have the sizes said; the page that plays goes from screen to screen in a browser
   with applied closed.
7. A page renamed is renamed in every `@` that names it; a deleted one shows struck through.
8. An agent lists a remark, answers it, and the answer shows on the open board within 2 s.
9. A file made before this step opens with nothing lost, and looks the same.
10. `pnpm check:full` passes; `pnpm bench:merge` stays within the baseline at each merge that touches a hot path.

## Out of scope

- **Import of other tools' files**, still refused. The downloads of C are the one way out, asked for on 2026-12-24.
- Video, stickers, votes, a timer, live sharing with cursors.
- A small working page set on the board (HTML that runs): later.
- The Table page with its formulas. The comparison of a database page with the real database: its own spec.

## Open questions

Answered by the approval, as recommended: the page that plays is made of the screens' pictures; C pins a remark and E is the
eraser (neither is in the board's table of tool keys today).

## Validation

Approved by the user on 2026-12-24.

## As built

### The same screen everywhere (A, items 1 to 8, 2026-12-25)

- The object's bar hides while the panel, which says the same, is open; while a line is written; while a screen plays. It
  goes under what is chosen, over it on a database page, and never over a screen's bar.
- A bubble of the bar stays open while what was just made is saved and baked, some two seconds after: the bar is told by
  its objects, not by their keys, which change then. Before 2026-12-26 the first setting applied after closed it.
- On a variables page the bar is at the end of its line. A line written to its end has it on its section's title line, and
  under it once that title is scrolled away.
- On a database page a relation is drawn by its handles or its tool, not from the bar.
- A pencil stroke has its three widths; a width typed, which only took the nearest of them, is gone.
- "To check" lists what may be wrong, then apart what is not described. It is read again at each return to the search.
- Ctrl+K finds, under Settings, those of what is chosen, once words are typed; choosing one opens the panel on it. A
  variables line's settings are not in the table: the bar and the panel have them all.
- What was asked for by "Add a setting" is forgotten when something else is chosen. It stays when an object
  just drawn gets its id, some two seconds after.
- The settings of the tool in use load after the first script, which is smaller than before this step. The text field and
  Play (`late-play.ts`) are fetched as the board starts too: a Play asked for before its code is there waits for it.
  So do a text, a cell of a small table and the line of the empty board (`awaited-field.ts`): what is typed before their
  field is there is typed in it.

### A formula being written when the page goes (2026-12-26)

- It was lost whenever the page still waited for anything: its box not numbered yet, another formula or change on its way.
  It now goes in the page's last request, with the changes and after them (`blocks`, `live-layer.md`, "The page goes"), kept as
  typed, ended or not, and written once.
- A variables page sends at once, as it goes, the changes that waited for the one before them, each line as it was last left.
- Among the words of a text, one that was there is changed; a new one not ended stays as words, as its number must come
  from the server before the text can hold it.
- The letters nobody has made get no box when the formula that reads them is kept this way: the page that draws them is gone.
- What is left: an undo or a redo of a formula, or lines put on the whiteboard, still waiting for an answer as the page goes.

### Writing first (B, items 9 to 13)

- The object is made when the line is left, in one step of the history with its arrow. Nothing is chosen after, so that the
  next click opens a line.
- A line opened by a click moves the view only once something is typed. Copied objects, a picture, a long text or cells
  pasted in a line still empty go to the board, where the click was; so does Ctrl+A.
- An object below another keeps its link: it is joined to what the one above is joined to.
- A table's type is read from the column's name, or typed after it (`price numeric(10,2)`). A table made with Tab is joined
  through the column that names the other (`customer_id`), else through one of the same name, else a column is added.
- A database page offers Table, Text and Note, not Value.
- A variables page already had its open line; what is pasted in one now goes in its own section.
- A new project's name fills in the desktop app's save dialog, which still asks where the file goes.

### C. The bar above a drawn screen (2026-12-25)

- A Play shows **pictures** of the screens, drawn off screen by the board's own renderer, in a canvas over the frame. The
  board's view no longer moves with it, and the downloads are the same pictures, so a file shows what the board shows.
- The key plays a screen out of sight, or under 90 px wide, after bringing it into the view.
- The bar stands for the frame's title and hides it. Under 24 px wide a screen has no bar.
- The page that plays does not carry the scrolls, the variants nor the links to a page: the menu says it of the first two.
- The desktop app saves through the system's own dialog, with no permission added.

### D. A small table (2026-12-25)

- It is a new kind of brick, a **grid** (shape 12, apart from a database's table), whose text holds everything: a line of
  column widths, alignments and cell fills, then a line a row, its cells parted by tabs. 50 columns, 500 rows, 1,000
  characters a cell and 100,000 in all. A migration widens the two limits of the board's file; no brick is written again.
- Its height is always its rows', so it is resized by its width alone. It does not turn. On a board where nothing was
  drawn yet, the font is not there: the table is laid out with rough widths, exact while nothing is written in it, and put
  right once the font comes, with no step of the history. One saved at another height is put right when it is chosen.
- "Table" is behind the dock's plus and in Ctrl+K. `/` opens the plus, on the board or in a line nothing is written in yet.
- Its bar has the fill of the cells chosen with their columns' alignment, the size and colour of its text, and the colour
  of its lines. It hides while a cell is written, and never covers the cells chosen nor the grips. "Add a setting" and
  Ctrl+K find the same settings.
- The cell chosen stays open to the keyboard: typing replaces its text, Enter or a double click opens it, the arrows move
  between cells. A grip above the column and one beside the row open their menus.
- Cells hold plain words on one line, wrapped to their column: a line break pasted in one becomes a space.
- Agents add one with `kind: "table"` and its `rows`, `columns` and `cells`, and read it back under the same names.
- `@`, checkboxes and web addresses stay plain words in a cell, which refuses the characters that mark a link. A renaming
  never rewrites a table.

### Text that links (E, items 23 to 26)

- A checkbox is a kind of line of the rich text, stored `- [ ] ` or `- [x] `. A rich text written before that held these
  characters keeps its look: the migration `20270304000000` writes a second space in it, which is not drawn.
- A numbered line is a plain line that starts with its number: only the editor knows of it (Enter, the order, the button of
  the bar). It has no hanging indent, so that a text of before that starts with `1. ` is drawn as it was.
- Checkboxes and numbers have a button beside the bullets', and Ctrl+Shift+9 and Ctrl+Shift+7. In the field, a checkbox
  being written shows as its dimmed marker, as a bullet does.
- A link is one run of the text, as a formula among the words is (`docs/specs/formulas-for-people.md`, item 35): the id of
  what it leads to, with the words it was last drawn with. The id is the link; the server writes the words again
  (`text_links.rs`) on each text that cites what was renamed, recalculated, deleted or brought back. They are kept because
  every drawer needs them, and because one deleted shows its last name.
- A value shows its name and what it is worth: `Mass = 3 kg`. An object is called by its name, else by its first line.
- `@` is offered in the texts of boxes, notes and free texts, not in a frame's title, a card's name nor an arrow's label,
  which hold no run today. Before a letter the list shows the pages alone. Its rows have an icon, the link in the text none.
- Back after a link within a page comes back to the place left, whose address is the same.
- An address becomes a link when it is typed or pasted; one already in a text stays as it is until it is written again.
- An object's link is its page's address with `&object=<id>`, the form a screen's link has too. Opening the page on that
  object is built with the screens.
- In the desktop app an address of http or https opens in the system's browser; any other is refused as before.
- Agents write and read `- [ ] `, `@[page 12: The plan]`, `@[object 34: Judge]`, `@[value 5: Mass]` and
  `[the shop](https://...)`; a link to what is not there is refused.
- The server's pictures draw Inter about a third of its size too high in its line, since before this step (`centring` in
  `lettering.rs` reads the foot of the "H" for its top). It is left so; squares and grounds are centred on the letters.

### Remarks (F, items 27 to 29)

- A remark is on an object by its id, or on a place of the page. A press on the empty inside of a frame, or on an arrow,
  pins a place, which does not move with it.
- The two tables are `remark_pin` and `remark_text` (migration `20270303000000`): the `remark` table of the remarks taken
  away in `20270223000000` still holds what was written then, and is left as it is.
- A remark is saved with its first text: one closed empty leaves nothing. The last text deleted takes the remark with it.
- Enter sends, Shift+Enter starts a line, a press elsewhere sends what is typed, Escape drops it. An answer to a settled
  remark opens it again.
- What the person writes in a remark is not a step of Ctrl+Z, which stays the board's: a text is edited or deleted from
  the thread. An object deleted keeps its remarks aside, and the one its undo makes again has them.
- Open pages learn of a change by a revision in the board's description, asked for every 2 s. A page with an open remark
  also listens to the server (`/v1/remarks/news`, one connection, let go while the window is hidden): by the description
  alone an answer took up to 2.08 s to show, and at most 0.05 s since. Nothing is sent nor loaded for a project without
  remarks, and a page without an open one follows no frame of the board.
- The remarks' code is fetched as C is pressed. From the press that pins until the field has the keyboard, no key acts on
  the board (`kept-keys.ts`): what is typed or pasted lands in the field in its order, Enter there being a new line and
  sending nothing. Escape gives up, and so do a code that cannot be fetched and a wait of 10 s. The palette, the search,
  the card behind the dock's plus, the icons of I and the words of Replace do the same. A key pressed in the field is the
  field's own from the first one on, with what was kept written before it, however busy the page: Enter then sends.
- A pin whose last word is an agent's has the colour of the agent's name, and says who answered: an answer is seen with its
  thread closed.
- The pin of a screen, or of an object at its top, goes under the screen's top edge, off the buttons of its bar. The bar of
  what is chosen goes beside a pin it would cover, and is not shown while a thread is open.
- Remarks are on the tables of a database page as on any object.
- Ctrl+K has the tool too, "Remark (C)", and so has the card behind the dock's plus. The search takes "remarks" from its fourth letter, and lists the settled ones
  after the open ones, neither counted.
- Agents have `list_remarks`, `pin_remark`, `answer_remark` and `settle_remark`; they sign with the name they give, else
  "Your agent", and answer no settled remark. A remark an agent pinned and that was answered since is not undone.
- In a centred or right-aligned text, neighbouring checkboxes start together, the longest line placed by the alignment. In
  the open field, a text that holds other lines too shows it only once closed.
- A value that is on no page is not offered by `@`.

### Tidying (G, items 30 to 33)

- **Tidy up** is a pure function (`tidy.ts`), also in the bar, the panel and Ctrl+K. The gap is the usual one of the
  objects chosen; what is in a group or a frame moves with it; what is locked stays, and is not tidied around.
- **Find and replace** opens from a button beside the tree's search. The server does it (`replace.rs`), as most pages are
  not loaded: the same reading of the texts gives the list shown and does the change, a page at a time, in one transaction.
- Capitals are ignored in what is looked for, accents are not. A word that starts with a capital, or is all capitals, keeps
  that when nothing was typed with a capital. The labels of arrows and the titles of frames are words too.
- Each page changed gets one step in its own history: Ctrl+Z undoes the page shown, and any other once it is opened. As all
  the history, it lasts until the page is reloaded; after that, the project's versions are the way back.
- Left as they are, and said: links, formulas, results, what is locked, and the names of databases, variables, layers and
  pages. So is a text that the new words would make another (a line that would become a title, a text past its limit). A
  prefab's copy that says what its original says follows it, so it is not counted.
- **A small table** is replaced cell by cell, each cell a place listed; a cell that would pass its limit is left out and
  counted. Search and replace read its words, never its stored widths and fills. Tidied up, it moves whole, its size kept.
  A remark pinned on it stands beside its corner, not over it, so that the grip of its last column stays free.
- **The eraser** takes whole strokes, never a part of one; a line drawn in several pieces goes whole. On a database page E
  stays the key of a list of values: the eraser is under Ctrl+K there.
- **The shortcuts** are read from the commands and the tools; the few keys that are no command (Space, Escape, the arrows)
  are in a table beside. A unit test reads the sources for keys and fails on one the list does not show.
