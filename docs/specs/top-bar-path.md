# The path in the top bar, folded into "…" when it is too long

- **Status:** Draft, waiting for approval. Asked to be built on 2026-12-14 ("passe au chemin en
  haut maintenant"), from the canvas "Page tree: three directions"
  (https://claude.ai/artifact/Et5VCjhRx3KehQTf9pDJaf), artboard "The path in the top bar".
- **Depends on:** `whiteboard-shell.md` (§1, the top bar and its path), `page-tree-sections.md`.

## Objective

The top bar names where the page shown sits: its folder, every page above it, then its title.
When the pages nest deep, today each name shrinks to an ellipsis and the path becomes unreadable.
Instead, the path keeps its first and last names whole and folds the ones between into a single
"…", which lists them when pressed.

## Use cases

1. **A short path:** "Diagrams / Diagram gallery" is shown whole, as today.
2. **A long path:** "orders table" lies under "Order service", under "Zoom into a service", under
   "Diagram gallery", in "Diagrams". The bar is too narrow for all of it: it shows
   "Diagrams / … / Order service / orders table".
3. **What "…" hides:** a click on "…" lists "Diagram gallery" and "Zoom into a service", in that
   order; a click on one opens that page.
4. **A wider window:** the window is made wider, or the tree hidden: the path unfolds as far as
   the room allows.

## Key functionality

1. **What stays:** the folder (first), the page right above the one shown, and the page shown are
   never folded. The pages above are folded from the top one down, one at a time, until the path
   fits in the bar.
2. **When:** the path folds only when it does not fit in the room the bar gives it, measured, not
   past a fixed number of levels. It is measured again when the path or the bar's width changes.
3. **"…":** a button between two slashes, grey on a light grey, named "Show the hidden pages". It
   opens the lists' menu (`list-menu.tsx`) under it, one line per hidden page with the page's
   icon, the top one first; Escape or a click outside closes it. Like the crumbs, it does not take
   the keyboard from the board.
4. **A single long name:** once everything that can fold is folded, a name still too long ends in
   "…" (as today), with its whole name in its tooltip. Each page above keeps a maximum width of
   180 px.

## Technical requirements and design

- **Front only:** `top-bar.tsx` and `top-bar.css`.
- The folding is a count of hidden pages, kept in the component's state: it starts at 0 when the
  path or the bar's width changes (a `ResizeObserver` on the bar), and after each layout grows by
  one while the path overflows its box and pages are left to fold. No measuring of text in
  JavaScript: the browser's layout says whether it fits.
- The crumbs keep their classes and the path its role (`navigation`, "Path"), so the tests that
  read it keep working for a path that fits.

## Acceptance criteria

1. A path that fits is shown whole.
2. A path that does not fit shows the folder, "…", the page above and the page shown; "…" lists the
   others, which open from it.
3. Making the window wider shows more of the path again.
4. `pnpm check:full` passes.

## Out of scope

- Renaming a page from the path.
- Dragging a page onto a crumb.

## Validation

- Unit tests: a narrow bar folds the path and "…" lists and opens the hidden pages (the layout's
  widths stubbed, as jsdom has none).
- Look at it in the running app, on "orders table" of the gallery, with the window narrowed.
