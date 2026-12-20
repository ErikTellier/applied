# Whiteboard shell: one page tree, a dock of blocks, a selection bar and an inspector

- **Status:** Approved (Erik Tellier, 2026-12-13: "go"), the open questions answered as
  proposed (see Open questions). Design canvas "Applied interface",
  pages "1 · Shell" and "2 · Whiteboard": https://claude.ai/artifact/3hHNpQYQxDxXHs8FDKZUMR
- **Depends on:** `notebook.md` (sections, pages, subpages, page cards), `page-tree.md` (folds,
  kind icons, the lists' menu), `interface-shell.md`, `zoom-menu.md`, `inspector.md`,
  `selection-tab.md`, `pencil.md`, `frames.md`, `icon-library.md`, `images.md`.
- **Replaces:** the ribbon (`ribbon-unified.md`, `ribbon-tools.md`), the title bar's tabs, the
  sections list as a list of its own, and the selection's contextual tab.

## Objective

Applied becomes a living documentation and a sketching tool that one lives in every day. Its
interface is quiet and dense, Linear-like: one tree of pages on the left, the board in the
middle, an inspector on the right, a small dock of tool blocks at the bottom, and Ctrl+K for
everything else. No ribbon: the commands sit next to what they act on.

This spec covers the whiteboard only. It replaces today's interface, and turns the other page
kinds off for the time being: notes get their own rework, and the database (and the other diagram
types) come back on this shell, one block of tools each, afterwards.

## Use cases

1. **Finding one's way.** The user opens the app: the tree shows the folders (today's sections)
   and their pages, folded as they left them. They open "Checkout flow" with one click; the
   header reads "Shop / Checkout flow".
2. **Drawing.** They pick Shapes in the dock: the bar above the dock offers rectangle, ellipse,
   diamond, a fill and a line. They draw three boxes, link them with the Arrow tool, write a
   label with Text, frame them with Frame. The tool they use most never needs a menu.
3. **Restyling.** They select a box: a small bar appears above it (fill, shape, text size,
   alignment, more). The inspector on the right shows all of its properties.
4. **Tidying.** They select three boxes: the bar offers align, distribute and group.
5. **Writing.** They double-click a note and type; a text bar under it offers bold, italic,
   a list, a checklist.
6. **Everything else.** Ctrl+K opens one field that finds a page, a text on the board, or a
   command ("Insert an image", "Zoom to fit", "New page").
7. **A new page.** The tree's + makes a whiteboard under the current folder, its title ready to
   type; the empty board says how to start.

## Key functionality

### 1. The window

| Zone          | Content                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------ |
| Left, 240 px  | The tree (§2), the project's name at its top, "Saved" at its foot                                |
| Top, 44 px    | Hide the tree, Back, Forward, Undo, Redo · the path (folder / page) · the inspector's switch     |
| Middle        | The board: page title and date, top left; the zoom, top right (§7); the dock, bottom centre (§3) |
| Right, 280 px | The inspector (§5), shown or hidden by Ctrl+I, remembered                                        |

Ctrl+\ hides everything but the board (as today's Hide interface); Ctrl+Shift+\ hides the tree
only (today's Ctrl+Shift+H, which also clashed with a note's Highlight).

### 2. The tree

- One tree: the sections become **folders**, the first level of the tree, each with its pages
  and subpages under it (two levels, as today). No separate sections list. A folder keeps its
  colour as the tint of its icon.
- Each row: a chevron (folds, `page-tree.md`), the kind's icon, the title. On hover, "⋯" (the
  row's menu) and "+" (a new page inside).
- The project's name at the top opens the project's menu: New project, Open, Save a copy,
  Recent, Open the example (`gallery.md`), Agents (MCP), About and updates (today's File tab).
- At the top right of the tree: a search icon (Ctrl+K) and + (New page, N when the tree has
  the focus). + opens: Whiteboard (N), Note page and Database, both greyed "Later", then
  Folder (since the 1.0, Whiteboard and Folder only: §10).
- Drag to arrange, F2, ←/→, Delete and the row's menu stay as `page-tree.md` built them.

### 3. The dock

Four blocks, detached, bottom centre. Only the third changes with the page's kind.

| Block            | Buttons (name and key in the tooltip)                        |
| ---------------- | ------------------------------------------------------------ |
| Insert           | + alone, dark: a menu of Image, Icon (I), Page card          |
| Move and draw    | Select (V), Hand (H), Draw (P)                               |
| The page's tools | Whiteboard: Shapes (R, O, D), Arrow (A), Text (T), Frame (F) |
| Note             | Note (N)                                                     |

- The Eraser goes: a stroke is erased as any brick, selected then Delete. E is free.
- Line is not a tool any more: it is the Arrow tool with no heads (L keeps making one).
- Escape goes back to Select, as today.

### 4. The tool's bar (the double toolbar)

When the tool in use has settings, a second, thinner row of blocks sits above the dock. Each
setting is a block of icons; a choice is kept for the next brick drawn with the tool.

| Tool   | Blocks                                                                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Shapes | Shape (rectangle, ellipse, diamond, then the rectangle's outlines: rounded, slanted, pointed) · Fill (6 swatches) · Line (solid, dashed, none) |
| Arrow  | Path (straight, elbow, curve) · Heads (none, end, both, crow's foot) · Colour · Line (solid, dashed)                                           |
| Text   | Size (S, M, L, XL) · Bold, Italic · Align (left, centre, right) · Colour                                                                       |
| Note   | Colour (6) · Size (S, M, L)                                                                                                                    |
| Frame  | Format (free, slide 16:9, A4, phone, desktop: the frame's first size) · Background · Show the title                                            |
| Draw   | Pens (black, blue, red), Highlighters (yellow, green) · Width (fine, medium, bold)                                                             |

### 5. The selection's bar and the inspector

- **The selection's bar** floats above the selection (under it when there is no room), the
  daily settings only, and "⋯" for the rest (the context menu, §6):

| Selection          | Bar                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| A shape            | Fill · Shape · Text size · Align the text · More                                                                       |
| A note             | Colour · Text size · Align · More                                                                                      |
| A text             | Size · Bold, Italic · Colour · More                                                                                    |
| An arrow or a line | Path · Start head, End head · Colour · Dashed · Label · More                                                           |
| A frame            | Background · Layout (free, column, row, grid…) · More                                                                  |
| An image, an icon  | Replace · Border / Colour · More                                                                                       |
| A stroke           | Pen / highlighter · Colour · Width · More                                                                              |
| Several            | The count · Align (left, centre, right, top, middle, bottom) · Distribute (across, down) · Group · Fill (mixed) · More |
| Text being edited  | Bold, Italic, Strikethrough, Code, Link · Bullets, Checklist · Size · Align · the note's colour                        |

- **The inspector** is a panel on the right. With nothing selected it shows the page: its
  kind, folder, created and edited dates, its number of objects, the pages its cards lead to,
  and "On this page", the frames in order (a click zooms to one). With a selection it shows
  every property of today's contextual tab (`inspector.md`, `selection-tab.md`): the own place,
  the look, the text, the extras (opacity, outline, angle, a frame's layout, an arrow's route
  and follows), then Arrange (group, order, lock, move to a new page, delete), all as
  label/value rows and swatches. Several bricks: what they share, "Mixed" otherwise.

### 6. The context menu

A right-click on a brick or a selection: Cut, Copy, Paste, Duplicate · Bring to front, Send to
back (the Order submenu) · Group / Ungroup, Lock / Unlock · Move to a new page · Delete (red).
On the empty board: Paste, Select all, Zoom to fit. Each with its key on the right. The
browser's menu never shows.

### 7. Zoom

A quiet "85% ▾" at the board's top right. Its menu is today's (`zoom-menu.md`): − % +, Hand,
Zoom to fit (Shift+1), Zoom to selection (Shift+2, greyed without one), Zoom to 100% (Ctrl+0),
Hide the interface (Ctrl+\).

### 8. Ctrl+K

One field, at the top of the window, over a dimmed page. Results in groups: Pages (titles),
On this page and On other pages (the texts on boards, today's search), Commands (every command
of the dock, the bars, the menus and the project's menu, with its key). Enter runs or opens;
Esc closes. Ctrl+F opened it too, until it got the tree's search
(`layers-and-modes.md`, item 16). In the note editor Ctrl+K stays Link.

### 9. An empty page

The title shows "Untitled", selected for typing. In the middle of the board: "An empty
whiteboard. Draw with the tools below, paste an image or a text, or press + to insert a
picture, an icon or a page card."

### 10. The other page kinds, gone

The other page kinds are gone (`whiteboard-1-0.md`): the note pages and the database diagrams
left the code, front and server. New page offers Whiteboard and Folder; a page has no kind, and
no line says a kind comes back. As built here first, existing note and database pages opened
read-only with the line "This kind of page comes back with its own rework" (open question 1);
the 1.0 removed them.

## Technical requirements and design

- **Front only.** No change to the data, the API or the server: folders are the sections,
  renamed in the interface; the tree is drawn from `sections` and `pages` as they are.
- **New components** in `apps/web/src/ui/shell/`: `PageTree` (from `notebook-lists.tsx`),
  `TopBar`, `Dock`, `ToolBar` (the second row), `SelectionBar`, `InspectorPanel`,
  `CommandPalette`, `ContextMenu`, `ProjectMenu`. Each command is described once, as data
  (name, key, icon, enabled, run), as `commands.ts` does today, so the dock, the bars, the
  menus and Ctrl+K list the same objects.
- **Removed:** the ribbon (`ui/ribbon/`), the title bar's tab slot, the sections list, the
  inspector's tab form (its places move to the panel), the search box (into Ctrl+K), the
  Eraser tool. The database's ribbon commands, its side panel and contextual tab stay in the
  code, unreachable, until the database comes back on this shell.
- **The selection bar's place** is computed from the selection's screen box once per change
  of selection or view, never per frame while nothing moves; while the view pans it follows
  with the overlay layer, as the selection frame does.
- **Performance:** no per-frame allocation; the dock and bars are React, outside the PixiJS
  loop. The first script must not grow: the inspector panel, Ctrl+K and the menus load on
  first use (as the database panel does). Bench guard figures unchanged.
- **Keys:** one table, in the commands' data; the board keeps its own (V, H, P, R, O, D, A, L,
  T, F, N, I); Ctrl+K, Ctrl+I, Ctrl+\, Ctrl+Shift+\ become global; Ctrl+Shift+H is freed.
- **Tests:** the e2e specs that click the ribbon move to the dock, the bars and Ctrl+K. A
  helper (`apps/e2e/support/commands.ts`) runs a command by its name through Ctrl+K, so specs
  don't depend on where a button sits.

## Acceptance criteria

1. The window has no ribbon and no tab; the tree, the top bar, the board, the dock and the
   inspector are placed as on the design canvas.
2. The tree shows the folders and their pages; folds, drag, F2, Delete and the row's menu work
   as before; the project's menu holds every File command.
3. Every whiteboard command of today's ribbon and contextual tab is reachable without the
   ribbon: in the dock, a tool's bar, the selection's bar, the inspector, the context menu or
   Ctrl+K (a test lists them all through Ctrl+K).
4. The dock shows four blocks; the tool's bar appears for Shapes, Arrow, Text, Note, Frame and
   Draw, and its choices apply to the next brick drawn.
5. The selection's bar follows the selection while the view moves, and never covers it.
6. Align, distribute and group work on several bricks, in one undo step each.
7. Ctrl+K finds a page, a text on the board and a command; Enter runs it.
8. A new page is a whiteboard, its title being typed; the empty board shows the hint.
9. Note and database pages open read-only with the line of §10; no way to make a new one.
10. `pnpm check:full` passes; the bench's figures stay within the baseline (first script
    included).

## Out of scope

- The note page's rework and the database's tools on this shell (next specs).
- A dark theme (the canvas has a dark tree as a tweak only).
- New shapes beyond the rectangle's outlines (triangle, cylinder, parallelogram on the canvas).
- Insert › File and Insert › Link, a shape's link to a page or frame, and a shape's
  description (drawn on the canvas; each needs data of its own).
- Play / prototype mode (dropped).

## Open questions

Answered as proposed at the approval: existing note and database pages open read-only; Undo and
Redo in the top bar; folders one level; a shape's description and the frame formats beyond a
size preset come in their own specs (the frame formats' presets are in this one, §4).

1. **Existing note and database pages:** read-only with a line (proposed), or hidden from the
   tree until their rework?
2. **Undo and Redo** in the top bar (proposed), or keys only (Ctrl+Z / Ctrl+Y)?
3. **Folders:** the sections stay one level (proposed); nested folders later?
4. **A shape's description** (the "doc" part of the canvas's inspector): build it in this spec
   (a text per brick, in a table of its own), or in its own spec right after?
5. **Frame formats** (slide, A4, phone, desktop): in this spec (a size preset at drawing,
   proposed), or later?

## Validation

- `pnpm check` after each step; `pnpm check:full` before each commit.
- Looked at in the running app as the user does (no `?stats`): each state of the canvas's
  page 2, side by side with it.
- `pnpm bench:quick` before the merge, the first script's size checked.
