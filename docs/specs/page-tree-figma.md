# The page tree, Figma-like: the inspector's sections

- **Status:** Built (2026-12-16), on `feature/tree-figma`; direction B chosen ("B, les sections")
  and the spec approved ("Oui, code-le") by the user the same day. See As built.
- **Depends on:** `page-tree.md`, `page-tree-nesting.md` and `page-tree-sections.md` (the tree's
  behaviour, kept whole), `inspector-figma.md` (the style followed), `interface-shell.md`.
- **Design:** https://claude.ai/artifact/1csWopyQ6NYVwU9qRKVb7H, row "B. The inspector's sections":
  the tree in the app, then every state.

## Objective

The inspector was redrawn Figma-like; the tree on the other side of the board still has its own
look: a grey ground, taller rows, larger names, titles in capitals. The tree takes the inspector's
look, so that the two panels read as a pair: each top-level folder is a section, its pages are
rows of 28 px.

Only the look changes. What a click, a key, a drag or a menu does stays as it is, and so do the
roles and names read by a screen reader.

## Use cases

1. **The two panels side by side:** the user opens a page and selects a box. Both panels are
   white, with the same titles, row height, corners and lines between sections.
2. **Finding the open page:** it is the one row on blue, its name and icon in blue.
3. **A long project:** in a window 900 px high, about a fifth more pages show than today (a page
   takes 28 px, not 34).
4. **A deep branch:** thin grey guides still lead from a page down to its subpages.

## Key functionality

Sizes are in pixels. "Grey" is the inspector's `#6b7280`, "line" its `#eceef1`.

1. **The panel:** 280 wide as today, white, a line on its right. Text in the interface's font.
2. **The header:** 44 high with a line under it, level with the top bar's. The project's mark
   (18), its name (12, 600) and a small chevron that says it opens a menu; then Search and New
   page, icon buttons of 28 with 16 px icons, as the inspector's.
3. **A top-level folder is a section:** its colour as a 12 px square swatch, its name as typed
   (11, 600, no more capitals), its count of pages in grey on the right. A line between two
   folders, 8 of padding around each. Under the pointer, ⋯ and + take the count's place, as today.
4. **A page's row:** 28 high, no gap between rows, corners of 6, its name at 12, its icon at 16 in
   grey. 16 of indent a level (18 today). The chevron stays on the right.
5. **A folder inside another:** a row as a page's, with its folder icon in its colour, filled when
   folded, as today.
6. **The open page:** the inspector's pressed blue (`#e8f0fe`), its name (500) and icon in the
   accent's colour. The blue bar beside it goes; its guide is grey as the others.
7. **The guides:** 1 px, light grey, at every depth.
8. **The other states:**
   - under the pointer: `#f3f4f6`, as the inspector's rows;
   - with the keyboard: a 2 px accent ring around the whole row (around the name alone today);
   - folded, the open page inside: the name in 600, as today;
   - the count of folded subpages: plain grey digits, without their pill;
   - renaming: a white field of 20 with a 1 px accent ring, the name not moving as it opens;
   - dragging: the row faded as today; the drop's line is 2 px with a small ring at its start,
     which shows the level; a folder that would take the drop has a 1 px accent ring on blue;
   - a name too long: cut by "…", whole in its tooltip, as today.
9. **Pinned while scrolling,** as today: the folder's title at the top, the page right in it under
   it, on white, with a line under the pinned page.
10. **The saving's state:** at the foot, 32 high, a line above it, its dot and its word at 11.
11. **The menus** take the look of the inspector's: rows of 28, text at 12, icons at 16, keys in
    grey at 11, the folder's colours as squares of 18. This is the one menu the interface shares
    (`list-menu.tsx`), so the board's right-click menu and the top bar's "…" change with the
    tree's.

## Technical requirements and design

- **`page-tree.css`:** the values above. The tree's own colours are gone but for those the
  inspector uses too.
- **`page-tree-rows.ts`:** `TREE_INDENT_PX` 16, and the guide's offset for a 1 px line. The drop's
  depth reads the same constant, so the pointer's level follows the new indent.
- **`page-tree.tsx`:** the swatch, the open page's guide no longer singled out, the drop line's
  ring. Roles, `aria-*`, labels, keys and handlers do not change, nor do the class names the tests
  find rows by.
- **`project-menu.tsx`, `tree-icons.tsx`:** the header's chevron (decorative) and the icons' sizes.
- **`styles.css`:** the rules of the shared menu (`.notebook-menu`, `.list-menu*`,
  `.notebook-swatch*`, `.notebook-confirm`).
- **Not touched:** `ui/inspector/`, `inspector-panel.css`, the engine, the contracts, the server.
  No dark theme: the app has none.

## Acceptance criteria

1. At 1440 × 900, the tree's header line and the top bar's are level; the tree's rows and the
   inspector's fields are both 28 high.
2. The states of item 8, the menus and the pinned rows look as on the canvas, in the real app.
3. Clicks, double clicks, every key of `page-tree.md`, drags and menus do what they did; the
   existing tests of behaviour pass without their expectations being changed.
4. Text on its ground has a contrast of 4.5:1 or more, the grey counts included.
5. No scroll bar, no name cut without its tooltip.
6. `pnpm check:full` passes.

## Out of scope

- Any change of behaviour: the chevron's side, what a click does, the menus' contents.
- The page icon, the same on every row since every page is a whiteboard.
- The saving's state as an icon in place of its word, a column resized by hand.
- The command palette and the dock.

## Open questions

1. **Names at 12 or 13?** On 14 December the tree was enlarged (names from 13 to 14, rows from 27
   to 32) because it was too compact to read. This spec goes back to 12, the size of the
   inspector's head, with rows still taller than then. Proposed: 12, judged in the running app;
   13 is a change of one value.

## Validation

- Unit tests: the indent, the guides' places and the drop's depth with the new values; no row's
  guide is singled out any more.
- The e2e suite as it is (`board-shell`, `board-notebook`, `board-page-cards`).
- In the running app, with the gallery: each state of item 8, the four menus (page, folder,
  project, board), scrolling with the pinned rows, a deep branch with long names, the tree hidden
  and shown again.
- No rendering path is touched, so no bench run.

## As built

- **Names at 12,** as proposed: read in the running app at 1440 x 900 beside the inspector. One
  value to change (`font-size` of `.page-tree`, and `.page-tree-subfolder`'s) if 13 is wanted.
- **The pages above the open one** are in the regular weight (500 before), as on the canvas: the
  open page is the only row set apart.
- **The counts on a tinted row** (under the pointer, open, or taking a drop) are in the inspector's
  darker grey (`#4b5563`), since `#6b7280` falls under 4.5:1 there.
- **The keyboard's ring** is an outline rather than an inner shadow, so that the guides pass under
  it.
- **Dropping between two folders:** the space there is now the two blocks' padding. A drop
  released in it goes where the line is; before, that gap counted as the space below the last row
  and sent the dragged page or folder to the end of the tree. The only change of behaviour.
- **A drag's depth** follows the new indent: a level starts every 16 px. The e2e test that drops a
  page under another aimed at 40 px, now the very start of the next level: it aims at 32, and
  expects the same result.
- **The shared menu's submenu mark** is a chevron icon in place of the "›" letter.
- **Checked in the running app,** with the gallery: the states of item 8, the menus (page with its
  submenu, folder, project, New page, board, a deletion's question), the pinned rows, a deep branch,
  a long name, the tree hidden and shown. The drag was played by events sent to the page, not by a
  real mouse.
- No rendering path touched, so no bench run.
