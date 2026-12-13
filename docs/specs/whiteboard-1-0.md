# Whiteboard 1.0: notes and database diagrams taken out of the code

- **Status:** Built; approved (Erik Tellier, 2026-12-14): an existing file is refused, not set aside, and
  the existing files (the dev, e2e and bench boards, the desktop app's) are deleted; the removed
  features' specs are deleted.
- **Depends on:** `whiteboard-shell.md` (the shell the 1.0 keeps).
- **Removes:** `notes.md`, `notebook.md`'s note pages, `diagram-pages.md`, and every
  `database-*.md` (editor, tables, indexes, relations plus, schemas and views, routines, detail
  levels, model pages, design checks).

## Objective

Applied 1.0 is a whiteboard, and only that. The note pages and the database diagrams leave the
code, front and server, with their formats, their migrations, their tests and their specs, so the
1.0 is smaller, faster to load and simpler to change. No compatibility is kept: a project file
made with notes or database pages is not migrated back (Open question 1 says what opening one
does).

## Use cases

1. **A new project** has whiteboards in folders, nothing else: New page makes a whiteboard; there
   is no "Later" kind in the menu, no line about kinds coming back.
2. **The first load** is lighter: no Markdown editor, no KaTeX, no database panel to fetch.
3. **An agent** (MCP) reads and draws whiteboards; it has no database or note tools.

## Key functionality

1. **Front (`apps/web`) deleted:** `src/notes/` (the Markdown editor and its parts),
   `src/diagrams/` (the page types and the database model, layout, checks, routines, views),
   `src/ui/database-panel/`, `database-tab.tsx`, `model-picker.tsx`, `problems-panel.tsx`,
   `note-page.tsx`, the database's board code (`board/database-*.ts`, `table-blocks.ts`,
   `relation-links.ts`, `model-views.ts`, the Database keys and tools in `board-engine.ts`,
   `shell-store.ts`'s database tools and model fields), the note's and the database's commands
   in `ui/ribbon/commands.ts` (the file keeps the whiteboard's table, which Ctrl+K lists; renamed
   `ui/shell/commands.ts`), and their icons.
2. **The shell:** New page offers Whiteboard and Folder; the tree shows one page kind; the line
   "This kind of page comes back…" goes; the note's own save state goes.
3. **Server (`crates/applied-server`) deleted:** `notes.rs`, `models.rs`, `diagram_rules/`, the
   agents' `database*`, `diagram.rs`, `notes.rs`, `views.rs`, the problems' and model's routes,
   the gallery's Data model page and note pages (the diagram gallery keeps its whiteboard
   diagrams), and their tests (`notes.rs`, `diagram_pages.rs`, `design_checks.rs`,
   `model_pages.rs`, the database parts of `mcp.rs` and `gallery.rs`).
4. **Data:** a page has no kind, no diagram type, no settings and no ink; a brick and an arrow
   have no role. The binary formats lose the role field, in both languages
   (`packages/contracts`, `crates/applied-contracts`), and the shared fixtures with them; the
   `database-*.json` and `columns.json` fixtures go.
5. **Migrations deleted, none added:** `20270102_notes`, `20270104_note_ink`,
   `20270106_diagram_pages`, `20270107_definition_texts`, `20270120_model_pages`. The ones before
   and between them (`notebook`, `page_folded`, `agent_journal`) stay, so a new file's schema is
   the whiteboard's alone.
6. **Tests and bench:** the database and notes e2e specs and unit tests are deleted, the skipped
   ones with them; the bench's "500 tables and 700 relations" scenario goes. The baseline is taken
   again on the 1.0 (`pnpm bench:baseline`), its first script expected well under today's.
7. **Specs:** the removed features' specs are deleted (git keeps them); `CLAUDE.md` and the
   project skill `run` lose their notes and database lines.

## Technical requirements and design

- One branch, `feature/whiteboard-1.0`, from `feature/whiteboard-shell`; commits in the order
  server and formats, front, tests and bench, docs, each passing `pnpm check`.
- Nothing whiteboard changes behaviour: the e2e suite minus the deleted specs passes unchanged.
- The bench guard: every whiteboard scenario within its baseline; the first script and the chunk
  bake measured before and after, the figures in the commit.

## Acceptance criteria

1. No file of the front or the server names a note page, a diagram page or a database object;
   `grep -ri "database\|markdown" apps/web/src crates/applied-server/src` finds only unrelated
   words (SQLite).
2. A new project, a new page, an agent's drawing work as before; `pnpm check:full` passes.
3. The first script is smaller than today's (408 kB gzipped), the figure in the commit.
4. The migrations listed in item 5 are gone; a new file has no `kind`, `diagram`, `settings`,
   `ink` or `role` column.

## Out of scope

- Any way back for files made with notes or database pages (no reverse migration, no export).
- The release of 1.0 itself (`pnpm release major`): when asked.

## Open questions

Answered at the approval: an existing file made with the deleted migrations is refused by the
server as today ("The applied migration … is missing"), and the existing files are deleted, as
they are test files; the removed features' specs are deleted.

1. **An existing file** (yours in `%APPDATA%\applied\board.sqlite`, the dev board) has applied
   the deleted migrations, so the server refuses it ("The applied migration … is missing").
   Proposed: on start, the app renames such a file aside (`board.old-2026-12-14.sqlite`) and
   starts a new, empty project, saying so once; the dev board is seeded again. Or: the server
   just refuses it, and you delete the file by hand.
2. **The specs of the removed features:** deleted (proposed; git keeps them), or kept in
   `docs/specs/removed/`?

## Validation

- `pnpm check` after each commit, `pnpm check:full` at the end.
- `pnpm bench:quick`, then `pnpm bench:baseline` once the figures are accepted.
- The app looked at as you use it: a new project, the gallery, an agent's drawing.

## As built

- **Kind column:** the notebook's migration was edited to make the page table without `kind`, so
  a file made before the 1.0 is refused either way: "The applied migration … is missing" or "… was
  edited".
- **`draw_diagram` kept:** the agents' `diagram.rs` is a whiteboard tool, not a database one.
- **Gallery:** its Data model panel is again the whiteboard class diagram it was before the
  database pages; the Lab notebook and Reading notes pages are gone.
- **Formats:** chunks are back to version 17 and the arrows' snapshot to version 9; a text is again
  at most 500 characters.
- **Desktop app:** a last project the server refuses makes the app stop at start without a word
  (it reopens the last project). Deleting the old project files, or picking another one, gets past
  it.
- **Figures (bench:quick, Edge, 180 Hz):** first script 349.7 kB gzipped (408 kB with the shell,
  baseline 379.8 kB); installer 7.5 MiB (10.8 MiB); the chunk bake 697 ms, over its 500 ms limit
  already on dev (684 ms); to the front and a grid cell dragged on 1 000 000: median 5.6 ms, p95
  11.2 ms (a frame missed now and then at 180 Hz, none dropped).
