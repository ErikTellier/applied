# Notes: pages of text beside the whiteboards

## Status

Built (2026-12-12). Approved with the open questions' proposed answers.

## Depends on

- `notebook.md`: sections, pages, a page's **kind**, page cards, Back and Forward, the search.
- `rich-text.md`: the board's texts are already small Markdown (titles, bold, italic, mono,
  bullets); a note is the same Markdown, with more of it.
- `images.md`: pictures stored once in the project's file (`/v1/images`).
- `ribbon-tools.md`, `selection-tab.md`: the ribbon built from a table of commands.

## Objective

A project holds whiteboards; it should hold notes too: a course, a meeting, a list of parts, the
reasoning behind a drawing. A **note** is a page of the notebook whose kind is `note`: a column of
text written as in Notion, styled as it is typed, kept as Markdown in the project's file. Notes and
whiteboards link to each other: a note shows a whiteboard's card, a whiteboard shows a note's card,
and either opens the other.

The editor is not written from scratch. The notes of _workbench_ (the user's earlier project,
`workbench/apps/front/src/notes`) are a CodeMirror 6 Markdown editor with a live preview, the "/"
menu, tables, callouts, code, formulas, pasted HTML and pictures: the parts taken over are
about 7 000 lines, with tests of their own. Its editing parts are taken over nearly as they are; what belongs to workbench's server
(rooms, people, cursors, history, properties, templates) is left there.

Typed pages (a database diagram with its own tab, its tools and its checks) come after, on the
same idea: a page's kind chooses its editor and its ribbon. Notes are the first kind after the
whiteboard, so they open that road.

## Use cases

1. **Take a course's notes.** In "Thermodynamics", the user picks Add page › Note. The page shows
   its title ("Untitled note", selected) and its date, then an empty line: "Type / for blocks".
   They write "# First law", a paragraph, "- " starts a list, "1. " a numbered one, "[] " a task.
   The marks hide once the cursor leaves the line: the heading reads as a heading.
2. **Format as they go.** Ctrl+B, Ctrl+I, Ctrl+E (code), Ctrl+Shift+H (highlight); Ctrl+Alt+1…3
   for headings; "/table" a 3 × 3 table edited as a grid; "/callout" a coloured box; "/code" a code
   block with its language; "$$" a formula drawn with KaTeX (useful for studies).
3. **Paste from elsewhere.** A paragraph copied from a web page, Word or Google Docs keeps its
   headings, lists, bold and links; cells copied from a spreadsheet become a table; a screenshot
   pasted becomes a picture, stored in the project's file.
4. **Link to the drawings.** "/whiteboard" picks a page of the project (or "New whiteboard"): the
   note shows its card, the whiteboard's thumbnail with its title. A click opens it; Back returns
   to the note where it was. "[[" links any page by its title, inline.
5. **Show a note on a whiteboard.** Insert › Page card picks the note: the card shows its title
   and its first lines. Zooming into it opens the note.
6. **Find it again.** Ctrl+F finds the words in the notes as in the whiteboards; a note picked
   opens with the words in view and selected.
7. **Work on it in two windows** (the desktop app and a browser on the same project): each saves;
   a save made from an older text is refused, and the window that made it says so and offers to
   keep its text or take the other.

## Key functionality

1. **A page's kind.** `page.kind` takes `note` besides `whiteboard`. Add page becomes a split
   button: Add page (the kind of the page shown), ▾ Whiteboard, Note. The lists show a small grey
   icon before a note's title. Move to new page stays a whiteboard command.
2. **The note's page.** The board, the tool bar and the zoom pill are not shown. The page is a
   column 720 px wide at most, centred, on white, with its title (editable, as a whiteboard's) and
   its date at its top. It scrolls; the view kept per page is its scroll.
3. **The editor (from workbench):** live preview (marks shown only on the cursor's line), headings
   1–3, bold, italic, struck, highlight, inline code, links (with their bubble to open or edit),
   bulleted, numbered and task lists (Tab and Shift+Tab nest them), quotes, callouts (note, tip,
   warning), dividers, code blocks with highlighting, tables (grid editing, columns' widths),
   formulas (KaTeX, inline `$…$` and block `$$…$$`), dates (`@today` as a pill), emoji by short
   code, the "/" menu, blocks moved with Alt+↑/↓ and selected whole, the find bar inside a note
   (Ctrl+H, the project's search keeping Ctrl+F), pasted HTML and spreadsheets, pictures pasted,
   dropped or picked. Its undo is the editor's own.
4. **Links between pages:** `[[` opens a list of the project's pages; a link is written
   `[title](page:<id>)` and shows the page's current title. A whiteboard block is a line
   `![title](page:<id>)` drawn as the page's card (its thumbnail, its title), a note's card as its
   title and first lines. Opening one goes through Back and Forward as a card does.
5. **The ribbon on a note.** The tools at the left are the text's: paragraph, headings 1–3,
   bulleted, numbered and task lists. Home: undo, redo, cut, copy, paste, bold, italic, struck,
   highlight, code, link. Insert: table, picture, whiteboard, page link, code block, formula,
   callout, divider, date. Draw is not shown. View: the lists hidden, the ribbon hidden. No
   selection tab. Each command says in the table which kinds it shows on (`pages`).
6. **Saving.** The text is saved 600 ms after the last key, and when the page is left or the
   window closed, with the revision it was made from; "Saving…" then "Saved" in the title bar. A
   refused save (an older revision) shows a bar over the note: "This note was changed in another
   window" with Keep mine and Take theirs.
7. **The search.** The project's search reads the notes' text; a result names its note and shows
   the line that holds the words.
8. **The look:** OneNote-calm. The page's fonts (Inter for text, a mono for code), sizes and
   colours are the board's; callouts take the board's soft colours.

## Technical requirements and design

### Data and API (server)

- A migration rebuilds `page` with `kind IN ('whiteboard', 'note')` and adds `body TEXT NOT NULL
DEFAULT ''` and `revision INTEGER NOT NULL DEFAULT 0` (a note's text and its revision; empty for
  a whiteboard).
- `GET /v1/pages/{id}/body` answers `{text, revision}`. `PUT /v1/pages/{id}/body` takes
  `{text, revision}`: saved and the revision raised if it is the current one, else 409 with the
  current `{text, revision}`. A body over 2 MiB is refused.
- Creating a page takes its kind. A note's region stays unused (0 bricks); deleting a note deletes
  its text with it, undoable as a page's deletion is.
- The search (`/v1/search`) reads `page.body` too, folded as the bricks' texts are, and answers
  the note's id and the line found.
- A page card of a note: the card's thumbnail is the note's title and its first 300 characters as
  plain text, drawn by the front, not baked.

### Front

- `apps/web/src/notes/`: the editor taken from workbench. Taken over: `MarkdownEditor`,
  `live-preview`, `format`, `line-kinds`, `slash`, `blocks`, `block-select`, `tables`,
  `table-model`, `callouts`, `code-blocks`, `code-language`, `math`, `dates`, `date-picker`,
  `emoji-shortcodes`, `paste`, `images`, `link-bubble`, `find-bar`, `typing`, `editor-focus`,
  `word-count`, and their tests. Each file gets applied's header comment and blocks; its styles
  move to `styles.css` with the board's variables.
- Left out: the rooms and cursors (`page-room-client`, `room-cursors`, `peer-cursors`,
  `use-page-room`), `drafts`, `PageHistory`, `diff`, `Properties`, `property-types`, templates,
  `SubPages`, `PageCalendar`, `IconPicker`, `CoverPicker`, `link-cards`, Mermaid and the diagram
  embeds, workbench's links to cards, routes and diagrams. `page-links` keeps only `page:`.
- `NotePage` (new): the column, the title and date, the editor, the save loop and its conflict bar.
  `BoardPage` shows it in place of the board when the page's kind is `note`; the engine stays
  loaded and idle, so going back to a whiteboard costs no reload.
- The ribbon's commands get `pages?: readonly PageKind[]` (whiteboard by default); the note's
  commands call the editor through a small interface (`NoteCommands`) the editor provides.
- New dependencies: `@codemirror/*` (state, view, commands, language, lang-markdown,
  language-data, search), `@lezer/markdown`, `@lezer/highlight`, `katex`. Loaded only when a note
  opens (a dynamic import), so a whiteboard's first paint does not grow.

### Performance

- A whiteboard's bundle and first paint are unchanged (the editor is a separate chunk). A note of
  5 000 lines opens under 300 ms and types without a frame over 16 ms (CodeMirror draws only the
  lines in view).

## Acceptance criteria

1. Add page › Note makes a note; its title, date and empty line show; the board's tools do not.
2. The marks of headings, lists, emphasis and code hide off the cursor's line; "/" lists the
   blocks; a table, a callout, a code block and a formula are made and edited.
3. HTML pasted from a web page keeps its headings, lists and links; spreadsheet cells become a
   table; a picture pasted is stored and shown after a reload.
4. A whiteboard's card in a note opens it; Back returns to the note at its scroll. A note's card on
   a whiteboard opens the note.
5. The text is kept after a reload and in the desktop app; a save from an older revision shows the
   conflict bar.
6. The search finds a word of a note and opens it on that line.
7. The ribbon on a note shows only the note's commands; back on a whiteboard, the whiteboard's.
8. The whiteboard's bundle does not hold CodeMirror; the bench's figures are unchanged.
9. Workbench's tests taken over pass in applied; unit and e2e tests pass.

## Out of scope

- Editing together (workbench's rooms), cursors of others, a note's history and versions.
- Properties, templates, sub-pages tables, a calendar, icons and covers of pages.
- Mermaid and diagrams written as text: a note shows real whiteboards instead.
- The board's texts edited with the same editor (styles shown while typing on the board): the
  next step once notes are in, since it fixes rich-text's known limit.
- Typed pages (a database diagram and its checks): after notes, on the same kind mechanism.
- A whiteboard drawn inside a note, owned by it: a note shows a page's card, never a copy.

## Open questions

1. Add page's default: the kind of the page shown (proposed), or always ask?
2. Formulas (KaTeX, ~280 kB, loaded with the editor) in the first version? Proposed: yes, for
   studies.
3. A whiteboard in a note: its card at a fixed height with its thumbnail (proposed), or a live,
   read-only view of the board that can be panned?
4. The note's width: 720 px (proposed), or a toggle for full width as in Notion?

## Validation

- Unit tests: workbench's editor tests taken over; the save loop and its conflict; the ribbon's
  commands by page kind.
- Server tests: the migration, the body's routes (save, 409, size), the search in notes, a note's
  deletion and its undo.
- E2E: use cases 1 to 7, in the browser; the desktop app checked by hand.
- Bench: the whiteboard's scenarios unchanged (the editor not loaded).

## As built

- Server: the migration `20270102000000_notes.sql` rebuilds `page` with `kind` ('whiteboard' or
  'note'), `body` and `revision`. `GET`/`PUT /v1/pages/{id}/body` (`src/notes.rs`): 400 without a
  text or a revision, 413 past 2 MiB, 409 with the current text and revision, 404 when the page
  is not a note; the same text saves nothing. The notebook carries each page's kind and its
  first 300 characters (`excerpt`); a page deleted carries its body, so Ctrl+Z gives a note back
  with its text. The search answers `notes: [{page, line, text}]`, the first line holding the
  words.
- The gallery (`pnpm seed --kind diagrams`) has a note, "Lab notebook", in its Notes section: a
  task list, a whiteboard's card, a table, a formula, a callout and code.
- Front: `src/ui/note-page.tsx` loads the text, saves it 600 ms after the last change and when
  the page is left (keepalive), and shows the conflict's bar (Keep mine, Take theirs). The editor
  (`src/notes/`, taken over from workbench) is loaded with `React.lazy`: the whiteboard's bundle
  holds no CodeMirror (the editor's chunk is about 650 KB, KaTeX's 250 KB).
- Ribbon: a command names the kinds of page it shows on (`pages`, a whiteboard alone by default);
  `tabsOf(kind)` drops Draw on a note; a note's tool bar (`NOTE_TOOLS`) holds the lines' kinds,
  Home its history, clipboard and marks, Insert its blocks and pages. Its actions are
  `note:<verb>:<value>`, run by the editor's `NoteCommands`. A note has no selection's tab.
- A note's card on a whiteboard shows its first lines as plain text (`plainExcerpt`, the
  Markdown's marks and tables' rows dropped), laid out once at 260 px, scaled to the card and cut
  to the lines that fit; double-click or zooming in opens the note.
- Add page's ▾ offers Whiteboard or Note; "+ Add page" makes a page of the kind shown.
- Editor: Ctrl+F stays the project's search; the note's find bar opens with Ctrl+H (F3, Ctrl+G
  move between matches). Alt+↑/↓ move a block. "[[" writes `[title](page:<id>)`, "![[" a
  whiteboard's card `![title](page:<id>)`. A Mermaid block shows as code. HTML pasted is turned
  into Markdown by `turndown`, a dependency added for it.
- Back and Forward bring a note back where it was scrolled: the scroll is written into the
  history entry (`noteScroll: {page, top}`) 150 ms after it stops, and set again once the editor
  is ready. A quote or a callout inserted from the ribbon under another quote keeps a blank line
  between them. "![[" in a project with no whiteboard lists a hint, which takes the "![[" away
  when picked. Escape closes a link's bubble before it picks the block.
