# Ribbon: one fixed bar on the left, three tabs, and ink on every page

## Status

Approved (2026-12-12). Step 1, the ribbon and the drag from the lists (items 1 to 13), built
(2026-12-12); step 2, ink on every page (items 14 to 19), built (2026-12-12) with the differences
in As built. Design: canvas "Ribbon: one fixed left bar, the tabs on
the right", artboards 1 to 8, variant 5 chosen
(https://claude.ai/artifact/VDRr6UvPbyQKsUiurbAW5Z).

## Depends on

- `ribbon-tools.md` and `selection-tab.md`: the ribbon described as data (`ui/ribbon/commands.ts`),
  the tool bar, the selection's violet tab and its Arrange group.
- `notebook.md`: the lists, Back and Forward, the page card (removed here).
- `notes.md`: a note's page, its Markdown body and its revision.
- `pencil.md`: the pen, the highlighter, the widths; the stroke's shape (`stroke-shape.ts`), kept
  apart from PixiJS, which the note's ink reuses.
- `page-tree.md`: the pages list, whose drag gains a drop on the board.

## Objective

The ribbon changes its left side from page to page and from tab to tab: a whiteboard shows the
tools, a note its line kinds, the selection's tab its Arrange; the commands used everywhere (Undo,
Copy, Back) move or hide. Five tabs split what belongs together: Draw holds the pens away from the
Pencil, Insert holds three commands, one of which (Page card) the tree does better by dragging.

After this change the left of the ribbon never changes, on any page, tab or selection, so the hand
finds Undo, Copy and the lists at the same place always. Three tabs remain, File, Home and View,
plus the selection's. And every page can be drawn on: the pen works over a note as it does on a
whiteboard, because writing over one's notes is the point of a notebook.

## Use cases

1. **A person undoes on a note, then on a whiteboard:** Undo is at the same place on both, and on
   the Shape tab when a shape is selected.
2. **A person sketches on a whiteboard:** picks the Pencil in Home; its pens, highlighters and
   widths appear at the end of Home; picks Blue, draws; V gives the text group back.
3. **A person has a shape selected and wants to draw a rectangle:** the tool button at the end of
   the fixed bar opens the tools; Rectangle; the selection's tab stays open meanwhile.
4. **A person puts a page on a whiteboard:** drags "Order lifecycle" from the pages list onto the
   board; its card lands where it is dropped, selected.
5. **A person annotates a note:** picks the Pencil (P) on a note, circles a sentence in red, draws an
   arrow to the margin and writes "check". Adds a paragraph above it: the circle moves down with its
   sentence. Picks V and goes on typing; the ink stays over the text.
6. **A person highlights a note by hand:** the yellow highlighter over three lines, the text
   readable under it.
7. **A person erases ink on a note:** V, clicks a stroke, Delete; Ctrl+Z brings it back.

## Key functionality

### The fixed bar (left, every page, tab and selection)

1. In this order, in groups: **Lists** (Ctrl+Shift+H) · **Back**, **Forward** · **Undo**, **Redo** ·
   **Cut**, **Copy**, **Duplicate** · **the tool** (variant 5).
2. Each acts on the page shown: on a whiteboard, the board's history and selection; on a note, its
   editor's (Duplicate duplicates the line or blocks picked, as Ctrl+D does there); a command that
   cannot act is shown disabled, never hidden, so nothing moves.
3. **The tool button** shows the tool in use (Select, Hand, a shape, Text, an arrow, Frame, Pencil)
   with a ▾; pressed, it lists every tool with its letter. On a note it lists Select (the text's
   caret) and Pencil only, the others being whiteboard tools.
4. Lists leaves View (it is the first button here), and Undo, Redo, Cut, Copy, Duplicate leave
   Home.

### Three tabs, then the selection's

5. **File**: unchanged (project, recent projects, version and updates).
6. **Home on a whiteboard** (artboard 1): the tools (Select, Hand · Rectangle, Ellipse, Diamond,
   Note, Text · Elbow arrow, Line, Frame · Pencil ▾), then Icon library and Image (from Insert),
   then the text group (colour, Title, Bold, Italic, Bullets).
7. **Home with the Pencil** (artboard 2): the pens, highlighters and widths (Draw's) take the
   place of the text group, at the end; another tool or Escape gives it back. The Pencil's ▾ opens
   the same choices as a menu.
8. **Home on a note** (artboard 3): Pencil and its pens first (as on a whiteboard, so drawing is
   one press away on every page), then line kinds, lists, marks, then the blocks (Insert's: Table,
   Picture, Whiteboard, Link to a page, Formula, Callout, Divider, Date, Code block).
9. **View**: zoom, fit, Hide interface (Lists gone). On a note, the zoom and fit are disabled.
10. **The selection's tab** (artboards 4, 5): Arrange first (Order, Group, Lock, Delete, and Move to
    new page, which leaves Insert), then the kind's settings, as `selection-tab.md` revision 3 has
    them. On a note, a stroke selected opens the Stroke tab as on a whiteboard.
11. **Draw and Insert are gone**; their shortcuts stay.

### Page card replaced by dragging from the tree (artboard 8)

12. A row of the pages list dragged out of the list and over a whiteboard shows the card it would
    make, dashed, at its landing place; dropped, the card is made there (as Page card made it) and
    selected; one Ctrl+Z removes it. Dropped on a note, it inserts a link to the page where the
    caret would land (as `[[` does). Within the list the drag still arranges pages; Escape
    cancels.
13. Page card's command, its button and its entry in the tests are removed; cards made before stay.

### Ink on every page

14. **The Pencil on a note.** P, or the Pencil in Home or in the tool button, on a note: the text
    stops taking the pointer (the caret stays where it was), and a press draws a stroke over the
    note, live, smoothed and tapered as on a whiteboard, with the same pens, highlighters and
    widths. A pen's touch with its eraser end, or the Pencil's Eraser (below), erases.
15. **Where the ink lies.** The note's column is the ink's plane: x from the column's left edge
    (strokes may go into the margins, up to the window's edges), y from the top of the line a
    stroke starts on. **A stroke follows its line:** text added or removed above it moves it up or
    down with the line; a line deleted takes its strokes' anchor to the line that takes its place.
    Text wrapped differently (a narrower window) does not move strokes sideways.
16. **Over the text.** Ink is drawn over the text, highlighters see-through under the text's ink
    colour; the note scrolls with its ink. Select (V) makes the text editable again; a click
    within 4 px of a stroke selects it (Stroke tab: colour, width, kind, Delete), a click elsewhere
    places the caret; a drag on blank margin selects strokes by a rectangle.
17. **Eraser.** A new choice beside the pens on every page: drags erase whole strokes they touch
    (no partial erase in this step). It is a tool of its own (E) on a whiteboard too.
18. **History.** A stroke drawn, moved, recoloured or erased on a note is one step of the note's
    history, interleaved with its text edits: Ctrl+Z undoes the last of either.
19. **Search, export, tree.** Ink does not change the search. A note's thumbnail and the page card
    of a note show its ink.

## Technical requirements and design

### Ribbon (front)

- `ui/ribbon/commands.ts`: `RibbonTab` becomes `'File' | 'Home' | 'View'`; a new `FIXED` list
  (the fixed bar) with `pages: EVERY`; Draw's commands become a `pencil` group of Home shown when
  the tool is the Pencil; Insert's commands join Home; `pageCard` is removed, `moveToPage` moves to
  the selection's Arrange. `tabsOf(kind)` answers the same three tabs for every kind.
- `ui/ribbon/ribbon.tsx`: the left bar renders `FIXED` and the tool button, whatever the tab; the
  right bar the tab's groups. The tool button reuses `ListMenu` (`ui/list-menu.tsx`).
- Note commands: `NoteCommands` gains `duplicate` (the editor's `duplicatePicked` / line copy).
  Back and Forward are the history's (`notebook.md`).
- The tree's drag (`notebook-lists.tsx`) passes the page's id in its `dataTransfer` under a type of
  its own (`application/x-applied-page`); the board and the note page take it on drop.

### Ink on a note (server)

- A note's ink is stored as **stroke bricks in the note's region**, the same rows, columns and
  points as a whiteboard's (`pencil.md`), so their codec, rule, changes, undo and copy are those
  already built. A migration gives every note page a region (`page.region`, as whiteboards have).
- New column `brick.anchor INTEGER` (NULL on a whiteboard): the character offset in the note's
  body of the start of the line the stroke follows; `y` is then the offset from that line's top,
  in CSS px at 100 %.
- The body's save (`PUT /v1/pages/{id}/body`) takes the moved anchors with the text
  (`anchors: [[brickId, offset], …]`) in the same transaction and revision, so text and ink never
  disagree; a 409 refuses both. The search ignores strokes.

### Ink on a note (front)

- `notes/ink.ts` (new, apart from PixiJS): the strokes of a note, their anchors mapped through
  each CodeMirror transaction (`ChangeSet.mapPos`), their screen y from
  `EditorView.lineBlockAt(anchor).top`. Tested without a browser.
- `ui/note-ink.tsx` (new): one Canvas 2D over the editor's scroller, the note's size, drawing the
  visible strokes as filled outlines built from `stroke-shape.ts`'s points (the same smoothing and
  taper); redrawn only when the strokes, the scroll or the layout change, never per frame at rest.
  The Pencil's live line uses `pencil.ts` as on a whiteboard.
- Pointer routing: with the Pencil (or Eraser) the overlay takes the pointer; with Select it lets
  it through to the text except within 4 px of a stroke.
- The note's history wraps CodeMirror's: a stroke step is a CodeMirror transaction carrying an
  effect, so undo and redo order text and ink as they happened.

### Performance

- A whiteboard: nothing on the engine's hot paths changes; the bench must not move. A note: the
  overlay is redrawn on scroll from the strokes in view (an index by anchor), aiming for 60 fps
  with 2 000 strokes on a note.

## Acceptance criteria

1. **Given** a whiteboard, a note and a shape selected, **then** Lists, Back, Forward, Undo, Redo,
   Cut, Copy, Duplicate and the tool button are at the same pixel x on all three.
2. **Given** the tabs, **then** they are File, Home, View, and the selection's when there is one.
3. **Given** the Pencil picked on a whiteboard, **then** its pens show at the end of Home; **when**
   V is pressed, **then** the text group is back.
4. **Given** a shape selected, **when** the tool button's Rectangle is picked, **then** a drag draws
   a rectangle.
5. **Given** a page dragged from the list onto a whiteboard, **then** its card is made at the drop
   and selected; Ctrl+Z removes it. On a note, a `[[` link is inserted.
6. **Given** a note, **when** P and a drag, **then** a stroke is drawn over the text; **when** the
   note is reloaded, **then** it is there, at the same place.
7. **Given** a stroke on line 5 of a note, **when** a paragraph is added above, **then** the stroke
   moves down with line 5; **when** Ctrl+Z, **then** it is back.
8. **Given** a stroke on a note, **when** V, a click on it and Delete, **then** it is gone; Ctrl+Z
   brings it back.
9. **Given** a body saved from another window, **then** the 409 bar refuses the text and the ink
   together.
10. The bench's scenarios are within their baseline.

## Out of scope

- Partial erase (cutting a stroke), lasso selection of ink, ink recognised as text or shapes.
- Ink tied to a word inside a line (a stroke follows its line, not a character).
- Drawing on File's or View's surfaces, or across two pages.
- Customising the fixed bar.

## Open questions

1. **The anchor.** Recommended: a stroke follows the line it starts on (15). The other way, ink
   fixed on the page as OneNote does, is simpler but leaves circles behind when text is added
   above. Decided by this approval.
2. **The eraser end of a pen** (14): erases where the device reports it; to check on the user's
   tablet.

## Validation

- Unit: `commands.spec` (three tabs, the fixed list on every kind, the Pencil's group),
  `ribbon.spec` (the fixed bar unchanged across tabs and selection), `notes/ink.spec` (anchors
  mapped through inserts, deletions, a deleted line), the tree's drag data.
- Server: the migration (regions for notes, `anchor`), the body's save with anchors (one
  revision, 409 for both), a stroke with an anchor on a whiteboard refused.
- E2E: the fixed bar's x on three pages; drag a page onto the board; draw on a note, add text
  above, reload; undo across text and ink.
- Looked at in the app (Edge), the bench's quick run.

## As built

### Step 1: the ribbon and the drag from the lists (2026-12-12)

- **The fixed bar** (`FixedBar` in `ui/ribbon/ribbon.tsx`, its buttons `FIXED` in
  `commands.ts`) is a toolbar named "Always there". Lists, Back and Forward left the title bar for
  it (the title bar keeps the mark, the project's name, the tabs, the search and the saving's
  state); Lists still says "Hide the lists" or "Show the lists". A disabled button is
  `aria-disabled`, so the bar never moves.
- **The tool button** is named "Tool in use: <tool>" (not the tool's own label, which Home's
  button keeps) and opens a `ListMenu` of the tools with their letters. On a note it is disabled
  until step 2 gives notes the Pencil.
- **Home**: the tools now include the Pencil, last; on a whiteboard the Pencil on shows Pens,
  Highlighters and Width in place of Colour and Text. The Pencil's own violet tab ("Pen") is gone:
  Home holds its settings. Insert's Icon library and Image join Home, icon-only.
- **A note's Home**: its line kinds, marks and blocks (Table, Picture, Whiteboard, Page link
  icon-only); its Undo, Redo, Cut, Copy and Duplicate are the fixed bar's, run by its editor
  (`NoteCommands.duplicate` is new: the blocks picked, else the block at the cursor).
- **Arrange**: Duplicate left it (the fixed bar has it); Move to new page joined it, last, for
  every kind, a card included.
- **The drag from the lists**: a page row carries `application/x-applied-page`
  (`PAGE_DRAG_TYPE`, `board/notebook.ts`) with `copyMove`. Over a whiteboard a dashed card of the
  zoom's size follows the pointer ("Drop: a card of the page here": the drag's data, hence the
  title, cannot be read before the drop); dropped, `addCard(id, point)` makes it there, selected,
  one step. The page shown, the board's first page and notes give no card, as before. On a note
  the link lands where dropped, a space put before it when it would touch a word.
- **Removed**: Draw and Insert, `tabsOf`, the Page card button and its menu
  (`ui/page-card-menu.tsx`), `addCard('new')`.
- **Found on the way**: the line's "…" never showed on a fixed tab, the measure reading the
  pinned slot (the line's first child) instead of the items' row. Fixed.

### Step 2: ink on every page (2026-12-12)

- **Stored with the text, not as bricks.** A note's ink is a JSON list in a column of its page
  (`page.ink`, migration `20270104000000_note_ink.sql`), not stroke bricks in its region with an
  `anchor` column. Each stroke is `{ anchor, x, y, width, height, color, points }`: the anchor the
  offset of its line's start, the box in CSS pixels from the column's left and that line's top,
  the points a board stroke's bytes (base64), checked by the same rule (`stroke_rule`). Why: the
  body's save already writes the text at one revision in one transaction; the ink rides in it
  (`PUT /v1/pages/{id}/body` takes an optional `ink`), so text and ink can never disagree, a 409
  answers and refuses both, and a deleted note comes back with its ink (`deleted_json`). The
  board's bricks, chunks and hot paths are not touched. At most 10 000 strokes, 2 MiB.
- **Drawn as SVG, not a Canvas 2D** (`notes/ink-view.ts`): one `<svg>` over the editor, a filled
  path a stroke, its outline built once (`strokeOutline` in `stroke-shape.ts`, the same widths,
  pressure and taper as the GPU's strip); a change of the text only moves the paths
  (`lineBlockAt(anchor).top`), measured in CodeMirror's measure phase. Highlighters are seen
  through at the board's 35 %. The live line is an SVG polyline, smoothed and tapered once kept
  (`keepStroke`).
- **The model** (`notes/ink.ts`) is a CodeMirror state field: anchors mapped through every change
  and set back to their line's start; each add, removal or restyle carries its inverse
  (`invertedEffects`), and a stroke step is isolated, so Ctrl+Z and the fixed bar's Undo order
  text and ink as they were made.
- **Tools on a note**: the tool button and Home offer Select, Pencil and Eraser; with the Pencil
  on, Home shows the pens, highlighters and widths in place of the text's groups. Picking the
  Pencil or the Eraser leaves the keyboard to the board's keys (P, E, V change the tool); Select
  gives it to the text. Within the text, P and E type letters.
- **Select on a note**: a click within 4 px of a stroke selects it (a dashed frame) instead of
  placing the caret; Delete or Backspace deletes it, Escape lets it go.
- **The Eraser** (E, `EraserIcon`): on a whiteboard a tool of the engine, deleting the strokes a
  drag passes over (strokes only, locked ones kept), the drag one step; on a note the same on its
  ink. Both sweep the way between two pointer events every few pixels, so a quick drag does not
  jump over a line. A pen's eraser end (button 5) erases on a note while the Pencil is on; not yet
  tried on a tablet (open question 2).
- **Not built in this step**: the Stroke tab for a note's stroke (recolour, width, kind) and
  moving a stroke on a note; the rectangle selection of ink; a note's thumbnail and card showing
  its ink (19). The model's restyle effect is there for the first.
- **Measured**: not the bench; the engine's pointer handlers gained one test of the tool, nothing
  per frame. The 60 fps with 2 000 strokes on a note is not measured.
