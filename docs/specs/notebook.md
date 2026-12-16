# Notebook: one file per project, sections and pages, page cards, and a calm one-line ribbon

- **Status:** Approved (2026-12-11). Its note pages and page kinds (the `kind` field, the typed
  pages) are removed by `whiteboard-1-0.md`: a page is a whiteboard, with no kind.
- **Depends on:**
  - portals and portal zoom (`docs/specs/portals.md`, `docs/specs/portal-zoom.md`, built): a
    portal's inside is already a region of its own on the same plane, in the same SQLite file,
    with its chunks, thumbnail, hit test, tools and history. A page is built on that region, and
    a page card on the portal's thumbnail and zoom;
  - the interface's shell (`docs/specs/interface-shell.md`) and the inspector
    (`docs/specs/inspector.md`): the title card, the tool bar at the bottom, the zoom menu and the
    inspector card are replaced by this shell;
  - the desktop app (`docs/specs/tauri-rust-sqlite.md`): it opens one file today, it opens a
    project's file.
- **Design:** the canvas "Interface redesign", page "Calm, OneNote-like", artboards C1, C2 and C3
  (https://claude.ai/artifact/92vJ9Az1qNpgMgicL9FDdd).
- **Place in the plan:** asked on 2026-12-11, after several proposals for the interface were set
  aside (an Office ribbon, a model of typed objects, templates). Applied is a tool to live in every
  day, for any field (software, mechanics, electronics, design, studies), and to give to others:
  a project is one file, its pages are free whiteboards (free notes come later), and the shell is
  as quiet as OneNote's.

## Objective

Applied opens a **project**: one SQLite file holding everything. A project has **sections**, a
section has **pages**, and a page is a **free whiteboard**, the board built so far. A page can be
placed under another page, as in OneNote, to arrange the list.

A whiteboard shows another page as a **page card**: its title and a live thumbnail. Zooming into
a card, or a double click, opens the page; **Back** returns where the user came from. A page may
have cards on several whiteboards: it is one page, never a copy. This replaces the sub-diagrams
that belong to one frame.

The interface is quiet: a title bar, a **one-line ribbon** with text tabs, two plain lists on the
left (sections, then pages), and the page with its title and date. A **contextual tab** appears for
the selection (Shape, Arrow, Frame, Picture, Pen) and holds what the inspector card holds today.

Nothing ties the core to one field: no word of software in it. A page also gets a **kind**, always
_whiteboard_ for now, so that typed pages (a database diagram with its own tab and its rules) can
come later without changing the shell.

## Use cases

1. **Start a project.** In the desktop app, File › New project asks where to save
   `Bike frame.applied`; the app opens it with one section, "Notes", and one empty page,
   "Untitled page". The title bar reads "Bike frame".
2. **Arrange the notebook.** The user adds the sections "Frame", "Electronics", "Parts", renames
   them, gives them colours and drags them into order. In "Frame" they add pages, drag "Welds" under
   "Geometry" (it is indented), and drag "Old ideas" to "Notes".
3. **Draw on a page.** The page shows its title ("Geometry", editable in place) and its date at its
   top left, then the dotted board. Everything built works as today: shapes, arrows, text, pen,
   images, frames, layouts.
4. **Link to another page.** On "Geometry", Home › Page card offers the pages of the project (and
   "New page"); the user picks "Welds". A card shows its title and thumbnail; arrows may end on
   it. The same page gets a card on "Overview" too: both cards show the same page.
5. **Go in and back.** Zooming into the "Welds" card until it fills the screen opens "Welds" (as a
   portal opens today); the page list highlights it. Back (the button at the top right of the page,
   Alt+Left, or zooming out past the page's contents) returns to "Geometry" where the view was.
   Opening "Welds" from the list and pressing Back returns to "Geometry" too: Back follows where
   the user came from, not a parent.
6. **Make a page from a drawing.** The user selects twelve bricks and picks Move to new page (in
   the selection's tab, or Ctrl+Alt+F). They move to a new page "Untitled page", placed under the
   current page, and a card takes their place, its title open for typing.
7. **Format a selection.** Selecting a rectangle shows a **Shape** tab after View: shape, corners,
   fill, border, opacity, text size, bold, italic, alignment, width and height, Arrange, Move to
   new page. Selecting an arrow shows **Arrow**; a frame, **Frame** (layouts); a picture,
   **Picture**. Clicking the board's empty space returns to the tab the user was on.
8. **Find something.** The search box in the title bar finds pages by title and bricks by text in
   the whole project; picking a result opens its page and flies to it.
9. **Give it to someone.** The user copies `Bike frame.applied` to a USB key; their brother opens it
   with File › Open in his own copy of Applied. No account, no server elsewhere.
10. **Start from the demos.** `pnpm seed` makes the development project afresh: one section, a
    page of 100 000 bricks (or the count asked), and `pnpm seed --kind diagrams` the diagram
    gallery as a project, its diagrams on pages linked by page cards.

## Key functionality

1. **The project file.** One SQLite file per project, extension `.applied`, holding the sections,
   the pages, every page's bricks, arrows, images and history, the thumbnails and the baked chunks.
   The desktop app opens one project per window. File › New, Open, Open recent (the last ten), Save
   a copy. The last project opened is opened again at start. The development server keeps
   `boards/dev.db` as its project. The boards made so far are demos: they are deleted, not
   converted, and the seeds make them again in the new format.
2. **Sections.** A name, a colour (the board's palette), an order. Added, renamed, recoloured,
   reordered by drag, deleted (with their pages, after a confirmation, and undoable).
3. **Pages.** A title, a date (created), a section, a parent page (for the indent, at most three
   levels as OneNote), an order, a kind (`whiteboard`), and a **region** of the plane where its
   bricks live (an inside's id today; the first page takes the root region). Added at the end of
   the section (Add page) or under the current page (Ctrl+Alt+N, or from a card); renamed in the
   list or on the page; moved by drag (into another section, under another page); deleted (its
   cards become plain frames titled "Deleted page", undoable).
4. **Page cards.** A frame bound to a page: it draws that page's title and its thumbnail (the
   portal's baked thumbnail, kept as built), takes arrows as any brick, and is resized freely.
   Several cards may show one page. Deleting a card never deletes its page. The card replaces the
   portal; a page has no owner frame.
5. **Navigation.** Opening a page sets the address (`?page=<id>`), loads its region's chunks, and
   puts the view where it was last on that page (kept per page in the file). A history of the pages
   visited in the window drives Back and Forward (Alt+Left, Alt+Right, the browser's buttons).
   Zooming into a card past 70 % of the screen opens its page, as the portal zoom does; zooming out
   of a page past its contents goes Back if Back leads to a page with a card of it, else nowhere.
6. **The shell.**
   - **Title bar:** the app's mark and the project's name (a menu: recent projects, Open, New),
     the search in the middle, the saving's state ("Saved", "Saving…", "Not saved") at the right.
   - **Tabs:** File, Home, Insert, Draw, View, then the selection's tab in violet. Text tabs, the
     active one underlined.
   - **The ribbon:** one line in a white rounded bar under the tabs. Icon buttons with a ▾ when they
     open a menu, a few with a label (Shapes, Arrow, Text, Page card), dropdowns for the font and
     size, thin dividers between groups. Commands that do not fit the window's width go into "…"
     at the end, the last group first. The chevron at the far right hides the ribbon (the tabs stay)
     and shows it again; Ctrl+F1 does the same.
   - **The lists:** sections (with their colour bar) then pages (indented by parent), text only;
     the current section and page highlighted; "Add section" and "Add page" at their top or bottom.
     The two lists can be hidden together (a button and Ctrl+Shift+H) to give the page the window.
   - **The page:** its title and date at the top left, on the board, moving with it; the dotted
     board; the zoom's percentage at the bottom right (a click opens the zoom menu's choices).
7. **The tabs' contents** (the inspector's and the tool bar's commands, moved; nothing is lost):
   - **Home:** undo ▾, paste ▾, select, hand, pen ▾, Shapes ▾ (the shapes and the note), Arrow ▾
     (arrow, line, curve), Text, Page card, font, size, bold, italic, fill ▾, border ▾, align ▾.
   - **Insert:** page card, new page here, picture, icon, frame, note, text, table of a layout.
   - **Draw:** pen, highlighter, eraser, colours, widths.
   - **View:** zoom to fit, zoom to selection, 100 %, grid, hide the lists, hide the ribbon,
     stats.
   - **Shape, Arrow, Frame, Picture, Pen:** the inspector's sections for that kind, in its order.
     A mixed selection shows the tab of the kinds' common settings (as the inspector does today).
   - **File:** the project's commands, and the board's export (PNG of the page or selection).
8. **The ribbon as data.** The tabs, groups and commands are described in one table
   (`apps/web/src/ui/ribbon/commands.ts`): a command has an id, an icon, a label, its kind (button,
   toggle, menu, dropdown, colour), when it shows (the selection's kinds) and what it runs. The
   ribbon draws that table; a future page kind adds a tab by adding rows.

## Technical requirements and design

### Data (server)

- A migration adds `section (id, name, colour, ord)` and
  `page (id, section, parent, ord, title, created, kind, region, view_x, view_y, view_zoom)`,
  and `brick.page_ref` (0, or the page a card shows). `page.region` is the inside id its bricks
  live in (0 for the first page). The board's title becomes the project's name, stored in
  `project (name)`.
- Old files are not converted: the demo boards (`boards/dev.db`, the e2e and bench boards,
  `%APPDATA%\applied\board.sqlite`) are deleted. A new file starts as a project with one section
  "Notes" and one page "Untitled page" on the root region. A file without the `project` table is
  refused with "This file was made by an older Applied".
- The seeds are rebuilt: `seed.rs` writes a project (one section, one page, its bricks, arrows and
  lines), `gallery.rs` and `diagrams.rs` write the gallery as one section of pages, each sub-diagram
  a page with its card; the bench's and the e2e's boards are seeded the same way.
- Changes to sections and pages (create, rename, move, delete, the card's binding) go through the
  change log as bricks do, so undo, redo and the saving's state cover them.
- The thumbnails stay keyed by region; a card reads its page's region thumbnail. Baking is
  unchanged.
- API: `GET /v1/project` (name, sections, pages), `PUT /v1/project/name`, `POST /v1/sections`,
  `PATCH /v1/sections/:id`, `DELETE /v1/sections/:id`, `POST /v1/pages`, `PATCH /v1/pages/:id`,
  `DELETE /v1/pages/:id`, `GET /v1/search?q=`. The board routes take the page's region, as the
  insides' routes do today.

### Desktop

- The app starts the server on the project's file; opening another project stops the server and
  starts it on the other file, then reloads the window. The recent projects are kept in the app's
  settings (`%APPDATA%\applied\recent.json`). File dialogs are Tauri's.
- At the first start, with no recent project, the app makes `Documents\Applied\My notebook.applied`
  and opens it.

### Front

- `apps/web/src/ui/`: `title-bar.tsx`, `ribbon/` (the commands' table, the tab strip, the one-line
  bar, the overflow menu), `notebook-lists.tsx` (sections and pages, drag to reorder), and
  `page-header.tsx`. `tool-bar.tsx`, `title-card.tsx`, `zoom-menu.tsx` and `inspector.tsx` are
  removed once their commands are in the ribbon; their state helpers (`inspector-state.ts`,
  `inspector-edits.ts`) are kept and feed the contextual tabs.
- The engine keeps one plane; opening a page is what opening a portal is today (`openView`,
  `closeView`), keyed by the page's region. The crumbs are removed: Back and the lists replace them.
- The ribbon reads the same `InspectorState` as the card did: no new per-frame work. The overflow
  is measured on resize only.

### Performance

- Opening a page of 1 000 000 bricks is as fast as opening the board is today (the bench's cold
  open). Switching between two pages already visited takes under 150 ms to the first full frame.
- The lists hold 2 000 pages without a frame over 16.7 ms when scrolled (virtualised past 200).
- The ribbon adds no work per frame; selecting a brick updates its tab within one frame.

## Steps (one commit each, in this order)

1. **The shell:** title bar, tabs, the one-line ribbon from the commands' table, the contextual
   tabs, the page header; the tool bar, title card, zoom menu and inspector card removed. One page
   still, the lists showing it alone.
2. **Sections and pages:** the tables, the migration, the seeds rebuilt, the old boards deleted, the lists, adding, renaming, moving,
   deleting, navigation and Back.
3. **Page cards:** cards bound to pages, Page card and Move to new page, zoom in and Back by zoom,
   the portals replaced by cards, the gallery seeded with pages and cards.
4. **The project file:** File › New, Open, Recent, Save a copy in the desktop app, `.applied`, the
   first project made at the first start; search.

## Acceptance criteria

1. Every command of today's tool bar, inspector card, title card and zoom menu is in the ribbon,
   and no other floating card is left on the board.
2. The ribbon holds on one line from 1024 px wide; past what fits, commands are in "…".
3. Selecting a shape, an arrow, a frame or a picture shows its tab within one frame; clicking the
   board's empty space returns to the previous tab.
4. A project with three sections and twenty pages, made, reordered and partly deleted, reopens
   identical after the app is closed; every step is undoable.
5. A page with cards on two whiteboards opens from both, Back returns to the whiteboard it was
   opened from, and renaming it renames both cards.
6. Move to new page on a selection leaves a card where the bricks were and the bricks, unchanged,
   on the new page.
7. `pnpm seed` and `pnpm seed --kind diagrams` make projects in the new format, and the e2e and
   bench boards are seeded the same way; no file of the old format is left in the repository.
8. A project file copied to another machine opens there with File › Open.
9. The bench holds its figures, with the cold open of a page of 1 000 000 bricks.

## Out of scope

- The free note page (its own spec, later), and merging notes into whiteboards.
- Typed pages (a database diagram with its tab, roles and validation rules): the `kind` field is
  stored now, nothing reads it.
- Sharing, accounts, sync, collaboration. Giving the file is the way to share.
- Export of a whole project (PDF of the pages): after the notes.
- A dark theme.

## Decisions (2026-12-11)

1. **Extension:** `.applied`.
2. **Undo:** one history per page; undo acts on the page shown.
3. **Sections, then pages**, as OneNote.
4. **The ribbon is shown** at the first start, on Home.
5. **No conversion** of the old files: they are demos, deleted; the seeds are rebuilt.

## Validation

- Unit tests: the commands' table (every former command present, the tabs' visibility by
  selection), the overflow, the history of pages, the lists' reordering rules.
- Server integration tests: the seeds (a project, the gallery's pages and cards), the
  sections' and pages' changes and their undo, the search.
- E2E: the use cases 2 to 7; the existing e2e moved from the tool bar and inspector to the ribbon.
- Bench: the cold open and page switch; `pnpm bench:quick` before each step's commit.

## As built

### Step 1, the shell (2026-12-11)

- **Zoom menu kept:** the zoom pill stays at the board's bottom right; the View tab repeats its
  commands. Only the tool bar, the title card and the inspector card are gone.
- **Inspector on the ribbon:** each of the inspector's sections is a drop-down button on the line,
  its controls in a panel under it (one open at a time; Escape closes it, a second Escape leaves
  the selection's tab). The Order menu is such a panel.
- **Page header:** the title only, no date: pages carry no date yet (step 2).
- **Crisp board:** the lists are 412 px wide and the title bar and ribbon 128 px high, multiples
  of 4, so the board starts on a whole device pixel at 125 %, 150 % and 175 %.
- **Stats overlay:** fixed at the window's bottom left, over the lists, not over the board.
- **E2E:** the window is 1 680 × 860, so the board keeps about the room the tests had; points are
  taken from the board's frame, not the window. `viewAt` ends with Ctrl+0, the view at 100 %
  exactly, so screen points fall on the board's units to the pixel.
- **Bench:** the window stays 1 280 × 800; the board is what the shell leaves of it, and the
  pointer zooms at its centre. A larger window that kept the board at 1 280 × 800 doubled the
  frame intervals of the busiest scenarios at 180 Hz (composing the window, not drawing the
  board). The pictures' scenario zooms in by as much as the board shrank, so pictures are as wide
  as they were measured at.
- **Ribbon overflow:** measured when the line or an item changes size or items come and go, not
  after every render: the inspector renders at every frame while a value is pressed.

### Step 2, sections and pages (2026-12-11)

- **Store:** a migration adds `section` (name, colour from the bricks' palette, order) and `page`
  (section, parent, order, title, created, kind, region, the view kept), and
  `board.notebook_rev`, a part of the description's tag. A file made before it gets one section,
  "Notes", holding one page on the board (region 0). A seed makes a new project: the default name
  ("My notebook"), one section, one page; the gallery names them "Diagrams" and "Diagram
  gallery".
- **Project name:** the board's title stays the project's name, renamed in the title bar. No
  `project` table and no `PUT /v1/project/name` until the project file (step 4).
- **API:** `POST /v1/sections`, `PATCH`/`DELETE /v1/sections/{id}`, `POST /v1/pages`,
  `PATCH`/`DELETE /v1/pages/{id}`, and one `PUT /v1/notebook/order` for every arrangement (a
  drag, its undo and its redo). A `POST` with an `id` gives back what a `DELETE` answered, so an
  undo restores the same ids and regions. A deleted page's subpages move up to its parent. The
  last section and the last page cannot be deleted. Three levels of pages at most. Keeping a
  page's view does not change the tag.
- **Regions:** a new page takes its region from the frames' ids (`reserve_groups`), so pages and
  today's portals share the plane's insides. A page's bounds come with the description.
- **Navigation:** the page shown is the engine's top level, in place of the board; portals open
  inside it as before. The address is `?page=<id>` (with `?in=` for a portal). The window's
  history drives Back (the page's button, shown while it leads somewhere, and Alt+Left) and
  Forward (Alt+Right). A page opens at the view it had in this window, else at the view kept in
  the file, else at its opening view (an empty page: its region's origin at the top left, 100 %).
  Since 2026-12-16 only Back and Forward do so: a page opened is shown whole (`zoom-menu.md`).
- **History:** one history a page; the notebook's changes are steps of the page shown, undone and
  redone by their own requests. Adding a page is a step of the new page; deleting the page shown
  opens the page before it, which keeps the step.
- **Lists:** click opens (a section, its first page); double click or F2 renames; the context
  menu or the row's "…" renames, recolours, adds a subpage or deletes (a section after a
  confirmation in the menu). A drag sets the place by the height and the depth by how far right
  it is dropped; dropped on another section, the page moves there. Ctrl+Shift+H, or the page's
  "Hide lists", hides both lists.
- **Page header:** the title and the creation date. The empty page's hint says "page".
- **Crumbs kept:** they stay for portals until page cards replace them (step 3).
- **E2E:** the suite takes about 4.4 min on this machine today, at the last commit as well as
  with this step, and `board-ellipse`'s first test overruns its 30 s there in both. The machine is
  slower, not the code.

### Step 3, page cards (2026-12-11)

- **A card is a frame whose `inside` is its page's region.** No new column: the portals' inside,
  thumbnails (baked once a region, shared by every card of it) and zoom mappings are reused as
  they were. Several frames may show one region; the front's table keeps an entry a card, keyed
  by its frame, and draws each with its own sprite on the shared texture. The project's first page
  lives on region 0, which is no inside: it has no card (Page card does not list it).
- **Titles on the server.** A page renamed writes its title in all its cards; a card's title
  written renames its page and its other cards (an empty title gives "Untitled page"). Both are
  logged as changes of the bricks, so open pages see them through the poll, and the notebook
  through its tag.
- **Deleting a page** turns its cards into plain frames titled "Deleted page" (`inside` 0); the
  `DELETE` answers their ids (`cards`), and the `POST` that gives the page back makes them its
  cards again, if they are still plain frames. A deleted section does the same for its pages.
- **Opening a page through a card** (a double click, its badge, Open page in the Frame tab, or
  Ctrl+wheel past `ENTER_FILL`) is the portals' flight, then the page shown at the view mapped from
  the card. The window's history entry keeps the card (its page, box and bounds), so a zoom out of
  the page's contents past `LEAVE_FILL` goes Back when Back leads to the page holding it, the view
  there set where the card shows the same.
- **Move to new page** (Ctrl+Alt+F, Insert › Move to new page, the Frame tab) replaces Make
  diagram: a page under the page shown (beside it at the third level), the bricks moved to its
  region, a card where they were. A plain frame selected alone becomes the card and names the
  page. One undo step: `History.attach` joins the page made to the bricks' step; undone, the bricks
  come back and the page is deleted; redone, the page is given back first.
- **Page card** (Home and Insert): a menu of the pages by section, and New page; the card is
  320 × 200 at the view's centre.
- **Removed:** the crumbs, the levels within a page, Escape going up a level, the `?in=` address
  (an old one loses it), and Unpack (copy and paste, or Ctrl+Z, bring bricks back).
- **Load:** a load opens its page whole, as before; the view kept on a page is for coming back to
  it from another.
- **Gallery:** its portals become pages titled after their frames, under the page holding the
  frame (the first section's), their frames their cards (`pages_for_cards`).
- **Kept as it was:** a page reached through a card is tinted with the card's fill, as an inside
  was.

### Step 4, the project file (2026-12-11)

- **The window reaches the app through HTTP only**, as before: the desktop app gives its server a
  `Desktop` (`project.rs`), and `GET /v1/project` (whether the app is there, its recent projects)
  and `POST /v1/project/{new,open,copy,recent}` hand it the commands, answered at once (202). The
  app shows Tauri's dialogs (`tauri-plugin-dialog`) on a thread of its own; another project gets a
  server of its own, the window is pointed at it, then the old server is stopped. Without the app
  (the development server, the e2e, the bench) the routes answer 404 and the front shows the
  commands disabled ("in the desktop app") and no project menu.
- **Commands:** the File tab (New, Open, Save a copy) and the menu beside the project's name in
  the title bar (the same, and the recent projects). New asks where to save; its name is the
  file's. Save a copy writes a whole file with `VACUUM INTO`, never over the project open.
- **Recent projects:** the last ten, in `%APPDATA%\applied\recent.json`. At start the app opens the
  last one still there, else makes `Documents\Applied\My notebook.applied`. A recent project no
  longer there is said so and forgotten. `APPLIED_BOARD` (the bench) remembers nothing.
- **No `project` table:** the board's title stays the project's name (as in step 2). A file of
  another program (tables, but not the migrations' table) is refused untouched: "This file is not
  an Applied project." The old `%APPDATA%\applied\board.sqlite` is left where it is, unread.
- **Stopping a server lets go of its file:** the baker's task ends when its app is dropped, so the
  app can open another project (and the file can be moved) once the old server stops.
- **Search:** `GET /v1/search?q=`: the pages whose title holds the words and the bricks whose text
  does (20 of each, the case of Latin letters ignored, `%` and `_` taken as themselves), each brick
  with the page of its region. The box in the title bar's middle searches 120 ms after the last
  key; a page picked opens, a brick picked opens its page and the view flies to it.
- **Title bar above the ribbon** (`z-index` 3), so the search's results and the project's menu
  open over it.
- **Not verified here:** the desktop app's dialogs and the switch between projects. WebView2's
  debugging port does not answer on this machine (the bench's desktop scenario fails the same way),
  so the window could not be driven. The first start was checked: the first project and
  `recent.json` are made.

### After step 4: the page's view and the lists (2026-12-12)

- **A page opens below its header:** the opening view, and the fit of a page, keep its contents
  out of the screen its header, its buttons and the zoom menu cover (`PAGE_INSETS`: 104 px at the
  top, 40 at the sides, 80 at the bottom; `fitView` and `openingView` take insets).
- **A card whose thumbnail has not come** (still baked, or on its way) says "Preparing the
  preview…" in its middle, rather than showing a blank box.
- **A kept view is used only while it shows some of the page:** a view kept on contents since
  moved or replaced (another program, a seed) opens the page whole instead.
- **A page lifted past the depth** (MAX_PAGE_DEPTH, by a seed's cards) is listed right after the
  page holding its card.
- **A name cut by the lists' width** shows whole in its tooltip.
- **A new project opens on a Welcome page** (`write_new_project`): how the notebook works in rich
  text, and two notes. The gallery's Welcome page is the same, with words to search for.
- **The lists are resized by their right edge** (`column-edge.tsx`): dragged, moved by the arrows,
  put back by a double click, kept in the browser. Each width is snapped so the lists and their
  border take a multiple of 4 px (the board on a whole device pixel at 125, 150 and 175 %); the
  sections from 140 to 400 px, the pages from 151 to 499.
- **The pages keep three levels** (the user's choice, 2026-12-12), as OneNote's.
- **The search ignores accents** as well as case (`fold`, written in both languages,
  `packages/contracts/fixtures/fold.json`): lower case, the Latin letters' accents taken away, æ, œ,
  ß and þ written out, combining marks dropped. The server folds the titles in Rust and the
  bricks' texts through a SQLite function (about 200 ms over a million texts when none matches).
- **Ctrl+F (⌘F) goes to the search box**; each result marks the words it matched, a brick by the
  line of its text holding them; a brick picked is selected once the view is there.
- **.applied files open with the app:** the installer associates the extension
  (`bundle.fileAssociations`), and Windows hands the file to the app as its argument.
- **The recent projects' menu** marks the one open, and takes another off the list by its ×
  (`POST /v1/project/forget`; the file stays where it is).
- **Checked in the desktop app** (release, over WebView2's debugging port, in the bench's mode):
  switching to a recent project starts its server, points the window there (the title follows),
  and frees the old file. WebView2's port answers once no other Applied window shares its launch;
  the earlier failures came from a window already open. New, Open and Save a copy, whose Windows
  dialogs cannot be driven without taking the screen, are not checked yet.
