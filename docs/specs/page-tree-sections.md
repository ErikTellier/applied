# Page tree in sections: a tree that is easier to read

- **Status:** Approved (Erik Tellier, 2026-12-14: "Oui, code-le").
- **Depends on:** `whiteboard-shell.md` (§2, the tree), `page-tree.md` (folding, renaming,
  dragging, the keyboard).
- **Design:** the canvas "Page tree: three directions"
  (https://claude.ai/artifact/Et5VCjhRx3KehQTf9pDJaf), artboard "B, airy as A (chosen)".

## Objective

The tree is too compact to read comfortably. Its first level, the folders, becomes **sections**:
titles under which the pages are listed. The rows grow, and a blue line follows the branch of the
page that is open, so the reader sees at once where they are. This step changes only the look, on
today's model: the folders stay one level, and pages keep their two levels of subpages. Nesting
without limit is a later step (`page-tree-nesting.md`), and so is the path in the top bar
(`top-bar-path.md`).

## Use cases

1. **Finding one's way:** the user opens the app. The tree lists the sections ("DIAGRAMS",
   "NOTES"), each with its colour and how many pages it holds, and the pages under them. The page
   that is open is on a blue background, and a blue line runs beside it and its parents.
2. **Reading a deep branch:** "Order service" is open under "Zoom into a service" under "Diagram
   gallery". Each level is 18 px further in, and the names are in 14 px.
3. **Folding:** a click on a section's title folds its pages; a click on a page's chevron folds
   its subpages; a click on a page's name opens it.
4. **Everything else as today:** renaming (double-click, F2), the row's menu (⋯), + on hover,
   dragging to arrange, the keyboard, a section's colour from its menu.

## Key functionality

1. **The section's title** (a folder of today): 30 px high, the name in 12 px capitals (600,
   letter-spaced 0.07 em, grey), an 8 px square of the folder's colour before it, and its number of
   pages at the right. 12 px of space above each section but the first. A click folds or unfolds
   the section. Its ⋯ and + show on hover, as on a folder's row today. A section has no chevron and
   no folder icon: its colour square and its capitals say what it is.
2. **A page's row:** 32 px high (27 today), the title in 14 px (13 today), 2 px between rows,
   indented 18 px a level (14 today). The page's icon is grey. The chevron moves to the right of
   the title, shown only when the page has subpages, rotated when open. The count of folded
   subpages stays, before the chevron.
3. **The open page:** a blue background (`--color-accent-soft`), its title and icon in the accent's
   colour, weight 600. The pages above it are in weight 500.
4. **The branch line:** each row on the open page's branch (the open page and the pages above it,
   below the first level) carries a 2 px blue line at the left, under its parent's icon. Other
   rows have no line.
5. **The column:** 280 px wide (240 today).

## Technical requirements and design

- **Front only:** `page-tree.tsx`, `page-tree.css` and `page-tree-rows.ts`. The notebook's model,
  the API and the server do not change.
- `TREE_INDENT_PX` goes from 14 to 18. The rows keep their classes (`page-tree-folder`,
  `page-tree-page`) and their roles, so the tree's helpers in the e2e suite keep working.
- A section's title keeps its row's semantics: a `treeitem`, `aria-level` 1, `aria-expanded`;
  folding stays on its button, renaming on F2 and double-click.
- The branch line is computed with the rows (`page-tree-rows.ts`: whether a row is on the open
  page's branch), not by walking the DOM.
- The board's width shrinks by 40 px: the opening and fitted views already follow the canvas's
  size.

## Acceptance criteria

1. The tree shows sections as titles in capitals, with their colour and count, and pages in 32 px
   rows of 14 px, indented 18 px a level.
2. The open page is on blue, and a blue line runs beside it and the pages above it.
3. Folding, opening, renaming, the menus, dragging and the keyboard behave as before.
4. `pnpm check:full` passes.

## Out of scope

- Folders inside folders, and pages deeper than two levels (`page-tree-nesting.md`).
- The path in the top bar folded into "…" (`top-bar-path.md`).
- A column that can be resized by hand.

## Open questions

1. A section folded shows only its title: should it show its count of pages there too? (Yes in
   the design.)

## Validation

- Unit tests: `page-tree-rows.ts` (which rows are on the open page's branch), the tree's rendering
  (a section as a title, the chevron on the right).
- E2E: the notebook's and shell's specs, unchanged but for what the look changes.
- Look at it in the running app, with the gallery board.

## As built

- **The branch line runs without a gap:** under each page of the branch, it goes down every row up
  to the next page of the branch, the siblings listed between them included
  (`page-tree-rows.ts`, `branchLines`), rather than only on the branch's own rows as the design
  drew it, which left holes where siblings came between.
- **The chevron stays at the row's right end:** the row's ⋯ and + show before it on hover, so the
  chevron does not move under the pointer.
- **A section's count** is hidden while its ⋯ and + show (hover or keyboard focus).
- **The scroll bar is out of sight:** the tree's scroll bar is transparent, and shows thin and
  faint only while the pointer is over the tree (asked on 2026-12-14: "rendre la barre de scroll
  beaucoup moins visible voire la supprimer").
