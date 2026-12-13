# Page tree: fold, kind icons, a full right-click menu

## Status

Built (2026-12-12), on `feature/ui`; approved as proposed (the chevron always shown, folds kept
in the project, the sections list flat). The first spec of the interface's overhaul. The note
kind and its icon are removed by `whiteboard-1-0.md`: every page is a whiteboard.

## Depends on

- `notebook.md`: the sections and pages lists, subpages (two levels under a page), the drag that
  arranges them, the row's menu (Rename, Add subpage, Delete page).
- `notes.md`: the page kinds (whiteboard, note) and Add page's ▾.

## Objective

The pages list becomes a real tree, as in Notion or an IDE's explorer: a page with subpages folds
and unfolds; each page shows its kind by an icon; and a right-click anywhere in the lists opens
the app's own menu, complete enough that nothing about a page needs another place.

## Use cases

1. **A long section.** "Zoom into a service" has 4 subpages and "From the system…" 3: the user
   folds both, and the section fits on the screen. Folded, they stay folded at the next start.
2. **What is this page?** At a glance, whiteboards and notes differ by their icon.
3. **Making a subpage.** Right-click on "Checkout flow" › New subpage › Note: the note is made
   under it, its title being edited.
4. **Rearranging without a drag.** Right-click › Move to section › Notes; or Indent (make it a
   subpage of the page above) and Outdent.
5. **Opening a hidden page.** A search result, a card or a link opens a page inside a folded one:
   its parents unfold, so the page shown is always in the list, highlighted.
6. **No browser menu.** A right-click in the lists never shows the browser's own menu (Back,
   Reload, Inspect), in the browser or in the desktop app.

## Key functionality

1. **Fold.** A page with subpages has a chevron before its icon (› folded, ⌄ unfolded), always
   shown; a page without has the same room empty, so titles stay aligned at each depth. A click on
   the chevron folds or unfolds, without opening the page; Alt+click does it to the subpages
   too. With a row focused, → unfolds (or goes to the first subpage) and ← folds (or goes to the
   parent). A folded page with the page shown among its subpages is highlighted lightly, so
   where one is stays visible.
2. **Folds are kept in the project** (each page's `folded`), so they are the same at the next
   start and in the desktop app, whose window's storage changes with its port. A page is
   unfolded by opening one of its subpages (use case 5), and by holding a dragged page over it
   for 0.6 s; a page dropped onto a folded one's place goes after its hidden subpages, and pages
   move with their hidden subpages, as now.
3. **Kind icons.** A 16 px icon before each title: a whiteboard (a frame with a small shape) and a
   note (a sheet with lines), grey, the current page's in the accent colour. Each future kind
   (a database diagram, notes.md) brings its own. The section rows keep their colour bar.
4. **The menu,** one component for the lists, drawn as the ribbon's menus: each item with its
   icon and, on the right, its shortcut; separators between groups; submenus (› on the right)
   opening on hover or →; arrows, Enter and Escape to move, pick and close; kept inside the
   window.
   - **On a page:** Open · New subpage › Whiteboard, Note · Rename (F2) · Move to section ›
     (each other section) · Indent (Tab), Outdent (Shift+Tab) · Fold all subpages, Unfold all
     subpages (when it has any) · Delete page… (Delete). Delete asks first when the page has
     subpages ("Delete “x”? Its 3 subpages move up a level."), and is undone by Ctrl+Z as now.
   - **On a section:** Open · New page › Whiteboard, Note · Rename · Colour (the swatches) ·
     Delete section….
   - **On the lists' empty space:** the pages': New whiteboard, New note, Fold all, Unfold
     all; the sections': New section.
   - The row's "…" opens the same menu under it.
5. **Shortcuts on a focused row:** F2 renames, Delete deletes (asking as above), Tab and Shift+Tab
   indent and outdent, Enter opens, ↑ ↓ move between visible rows.

## Technical requirements and design

### Data (server)

- Migration: `ALTER TABLE page ADD COLUMN folded INTEGER NOT NULL DEFAULT 0`.
- `GET /v1/notebook` gives each page's `folded`; the route that renames a page also takes
  `{ folded: bool }`. A fold is not an undoable change (it is a view, like the lists' widths).
- Indent, Outdent and Move to section are arrangements: `PUT /v1/notebook/order`, as the drag.

### Front

- `board/notebook.ts`: `visiblePages(listed, folded)` drops the subpages of folded pages;
  `hasSubpages`, `indentPage` and `outdentPage` give the arrangement (`movePage`), within
  `MAX_PAGE_DEPTH`.
- `ui/notebook-lists.tsx`: the chevron and icon in `PageRow`; `ui/list-menu.tsx`, the menu
  (items, separators, submenus, shortcuts, keyboard), replacing `ListMenu`; the context menu of
  the lists' empty space.
- `ui/icons.tsx`: `WhiteboardKindIcon`, and `NoteKindIcon` redrawn to match.
- No per-frame cost: the lists are React, outside the engine.

## Acceptance criteria

1. A page with subpages folds and unfolds by its chevron, Alt+click, → and ←; titles are aligned
   whether a page has subpages or not.
2. A fold is the same after a reload and after the desktop app is restarted.
3. Opening a page hidden in a folded one (search, card, link, Back) unfolds its parents.
4. Each page shows its kind's icon; the current one's is in the accent colour.
5. A right-click on a page, a section and the lists' empty space opens the app's menu, never the
   browser's; every item of Key functionality 4 works, by mouse and by keyboard.
6. Indent, Outdent and Move to section give the same arrangement as the drag would.
7. Deleting a page with subpages asks first; Ctrl+Z gives it back.

## Out of scope

- Duplicating a page (its bricks copied): a later spec.
- Icons or emoji chosen by the user per page.
- Selecting several pages at once.
- The app's other right-clicks (the board, a note's text): the board has its own menu, and a
  note's text keeps the spelling suggestions of the browser.

## Open questions

1. The chevron always shown (proposed), or only on hover, the icon taking its place otherwise
   (Notion)?
2. Folds kept in the project (proposed, they follow the file) or on this PC only?
3. The sections list: stay flat (proposed), or become the tree's top level?

## Validation

- Unit: `visiblePages`, `indentPage`, `outdentPage`; the menu's keyboard; the rows' chevron and
  icons (`test/ui/notebook-lists.spec.tsx`).
- Server: `folded` saved and given back (`tests/notebook.rs`).
- E2E: fold a page, reload, still folded; open a hidden page by the search, its parent unfolds;
  New subpage › Note from the right-click.
- Looked at in the running app on the diagram gallery.

## As built

- Server: migration `20270103000000_page_folded.sql`; `PATCH /v1/pages/{id}` takes
  `{ folded: bool }` (400 otherwise). A fold changes the notebook's revision: the description
  carries the notebook and is cached by its tag, so without it a reload would show the tree as
  it was before the fold. It is still not a step of the history.
- `board/notebook.ts`: `hasSubpages`, `visiblePages`, `ancestorsOf`, `indentPage`, `outdentPage`
  (after the parent's other subpages, so the pages after it keep their parent), `moveToSection`.
  The engine's `foldPage` shows the fold at once and sends it.
- `ui/list-menu.tsx`: the menu, used by the lists' every menu and Add page's ▾. An item's name is
  its label alone; its shortcut is said by `aria-keyshortcuts`. A submenu opens on the right, or
  on the left when the window has no room.
- `ui/notebook-lists.tsx`: the chevron (a button left out of the Tab order, named "Fold x" or
  "Unfold x"), the kind's icon, the count of the pages a fold hides. A right-click in the lists
  keeps the browser's menu only in a name being edited.
- "Delete page" carries "…" only when the page has subpages, the only time it asks.
- Use case 3: the subpage made is opened, as Add page does; its title is not put into editing.
- Tests: `test/board/notebook.spec.ts` (helpers), `test/ui/notebook-lists.spec.tsx` (the tree
  and the menus), `tests/notebook.rs` (folded), `board-notebook.spec.ts` (fold, reload, a page
  opened by the search unfolds its parent, New subpage › Note).
