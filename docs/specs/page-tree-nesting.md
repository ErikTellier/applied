# Nesting without limit: folders in folders, pages under pages at any depth

- **Status:** Approved (Erik Tellier, 2026-12-14: "Oui, code-le", with folders before pages and no
  folder under a page).
- **Depends on:** `notebook.md` (sections and pages, their routes), `page-tree.md` (folding,
  dragging, the keyboard), `page-tree-sections.md` (the tree in sections), `top-bar-path.md`.
- **Design:** the canvas "Page tree: three directions"
  (https://claude.ai/artifact/Et5VCjhRx3KehQTf9pDJaf), artboard "B, airy as A (chosen)": "Cloud"
  and "AWS" are folders inside the section "Diagrams".

## Objective

Today a folder holds pages only, and a page goes at most two levels under another. A project that
grows needs more: a folder "Cloud" inside "Diagrams", "AWS" inside "Cloud", and pages as deep as
the diagrams they describe. Folders nest in folders, and pages under pages, with no limit.

## Use cases

1. **A folder in a folder:** right-click on the section "Diagrams" › New folder: "Folder" appears
   inside it, its name ready to type ("Cloud"). Inside "Cloud", a folder "AWS".
2. **A page in a sub-folder:** + on "AWS" makes a whiteboard inside it.
3. **Deep pages:** "orders table" goes under "Order service" under "Zoom into a service" under
   "Diagram gallery": four levels, and New subpage on it makes a fifth.
4. **Arranging:** a folder dragged onto another goes inside it; dragged between two rows, it goes
   there, at that level. A page dragged right of a row goes under it, at any depth.
5. **Deleting and undoing:** a folder deleted takes its folders and pages with it, after the
   confirmation; Ctrl+Z gives all of it back.
6. **The path:** "Cloud deployment" in "AWS" in "Cloud" in "Diagrams" shows
   "Diagrams / Cloud / AWS / Cloud deployment", folding into "…" when too long.

## Key functionality

1. **Folders in folders:** a folder may lie inside another folder, at any depth. The folders of
   the first level stay the tree's sections (titles in capitals, `page-tree-sections.md`); a
   folder inside another is a row, with a folder icon in its section's colour (filled when
   folded), its chevron on the right, indented as a page of its level.
2. **Order inside a folder:** its folders first, in their order, then its pages, in theirs.
3. **Pages at any depth:** `MAX_PAGE_DEPTH` goes; a page may go under any page of its folder.
   A page is never under a folder that is not its own: it lies in one folder, and under a page of
   that folder or at its top.
4. **New folder:** the tree's + › Folder makes a section as today; a folder's menu gains "New
   folder", which makes one inside it.
5. **Dragging:** a folder may be dropped into another folder (onto its row, or between its rows
   at a deeper level), never into itself or one of its own folders. A page's depth follows the
   pointer, up to one level under the row above it.
6. **Delete:** a folder deleted takes every folder and page under it; the confirmation says how
   many pages. Undo gives back the folders, the pages, their ids and their regions.
7. **The path in the top bar:** every folder from the section down, then the pages above, then
   the page. The folders and the pages between the first folder and the last two names fold into
   "…" (`top-bar-path.md`); a folder there is a name, not a link.
8. **The keyboard:** → unfolds a folder or a page, ← folds it or goes to its parent row, as today.

## Technical requirements and design

- **Migration:** `section` gains `parent INTEGER NOT NULL DEFAULT 0` (0: a section of the first
  level). Nothing else moves: every folder of today becomes a section of the first level, and
  every page keeps its folder and its parent.
- **Server (`notebook.rs`):** `MAX_PAGE_DEPTH` and the depth checks go; walks up a parent chain
  stop at a row already met, so a broken chain cannot loop. `create_section` takes an optional
  `parent` (a folder that exists). `delete_section` takes the folder's whole subtree, and
  `create_section` with the deleted value gives it back. `write_order` takes
  `sections: [{ id, parent }]` in order (a bare id still means parent 0, so older callers work),
  and refuses a folder under itself or under one of its own folders. The description's notebook
  carries each section's `parent`.
- **Agents (`agents/tools.rs`):** the notebook they read nests folders as the tree does; creating
  a folder takes an optional parent folder. No tool deletes a folder, as today.
- **Front:** `api/notebook.ts` (`NotebookSection.parent`), `board/notebook.ts` (the lists, moves
  and undo without a depth limit), `page-tree-rows.ts` (rows for nested folders, their level and
  indent), `page-tree.tsx` (rows, menus, drops), `top-bar.tsx` (folders in the path).
- **Contracts:** the notebook's shape is the server's JSON, not a binary format: no fixture moves.
- **Performance:** a project holds tens to hundreds of pages; the tree is rebuilt on each change
  of the notebook as today, in a single pass over its rows.

## Acceptance criteria

1. A folder made inside a folder, and a page inside it, are kept after a reload.
2. A page goes five levels deep; New subpage works at any depth.
3. A folder dragged into another moves with its folders and pages; into itself, it is refused.
4. A folder deleted, then Ctrl+Z: everything back, the same ids and contents.
5. The path shows the folders, folding into "…" when long.
6. The migration keeps an existing project as it was.
7. `pnpm check:full` passes.

## Out of scope

- A folder under a page.
- Moving a page into another folder by its menu (dragging does it).
- Pages and folders mixed in one order inside a folder.

## Open questions

1. **Folders before pages** inside a folder (as file explorers do), or one order mixing them?
   This draft says folders first: it needs no shared order between the two tables.
2. **A folder under a page:** left out here. Is it needed?

## Validation

- Server tests (`crates/applied-server/tests/`): the migration on a project of today; a folder
  in a folder; a deep page; the refused moves (a folder into its own); delete and give back a
  subtree; `write_order` with bare ids.
- Unit tests: the rows of nested folders, their levels, the drop's target and depth, the path.
- E2E: a folder in a folder with a page, kept after a reload; a deep page; a folder dragged into
  another; delete and undo.

## As built

- **Open questions settled:** folders before pages inside a folder, and no folder under a page,
  as approved.
- **Dropping a folder:** over a folder's row, the upper half puts it before that folder (among
  its parent's folders), the lower half into it, last. To go last among the sections, it is
  dropped below the tree's last row. "Between its rows at a deeper level" is reached this way, so
  the pointer's depth is not read for folders.
- **A new folder inside another** takes its parent's colour and is named "Folder N"; like a
  section, it is made with a first page, which opens, and its name is then ready to type.
- **A folder inside another** shows its count of pages only while folded; a section of the first
  level shows it always, as before (hidden on hover).
- **The delete confirmation** counts the folders as well as the pages: "Delete “Cloud”, its
  1 folder and its 5 pages?" (one page: "page").
- **Agents:** the outline nests a folder's folders under `sections`; `create_section` takes an
  optional `parent`.
- **Not covered by the e2e suite:** dragging a folder into another (HTML drag and drop with the
  real mouse is unreliable in Playwright). The move, the refusal into itself and the order sent
  are unit tested (`notebook.spec.ts`) and server tested (`write_order`).
- **Checked in the app:** a folder made inside "Diagrams" from its menu, its page opened, the
  path "Diagrams / Cloud / Untitled page", the folder's icon filled once folded, the folder
  deleted after its confirmation.
