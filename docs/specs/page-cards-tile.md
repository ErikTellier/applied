# Page cards: a brick of their own, drawn as a tile, dropped from the tree

## Status

Built (2026-12-14). Approved the same day, as revised: a card becomes a brick type of its own and
is added by dragging a page from the tree. Design chosen: A, "Tinted tile" (design canvas "Page
cards without preview", `.design/cards/`). Its differences are in "As built". The tile's layout and its page types are
since 2026-12-20 those of `page-cards-names.md`.

## Depends on

- `notebook.md`, item 4: today a page card is a frame bound to a page (`shape` frame, `inside` its
  page's region). It draws the page's title above it and the page's thumbnail inside it, with a
  badge counting what it holds.
- `frames.md`: a frame is drawn behind every other brick, carries what lies inside it when moved,
  and writes its title above it. None of that suits a card, which is why it leaves the frames.
- `portals.md` and `portal-zoom.md`: the swap between a level and the page opened in it
  (`openView`, `closeView`, `thumbRect`), the picture faded out after a swap in by the zoom.
- `ribbon-unified.md`, item 12: a page dragged from the lists onto the board makes a card where it
  is dropped. The tree already sets the drag (`PAGE_DRAG_TYPE`) and the board already takes it.
- `page-thumbs.md`: the server bakes every whiteboard's thumbnail. A note's card still shows it.
- `diamond-and-colours.md`: the board's eight fills and colours, by the same index.

## Objective

A page card is a brick of its own kind, the **card**, as an icon or a picture is: a link to a
page, drawn as a tile in its colour with the page's icon, its name and its type, the same for
every type of page. It is placed by dragging a page from the tree onto the board. Being its own
kind, it behaves as a block and not as a frame: it lies in the bricks' order, is grabbed anywhere,
carries nothing when moved, and writes its name inside it. The board no longer loads one picture
per card.

## Use cases

1. **Dropping a page.** The user drags "Data model" from the tree onto the board. While dragging,
   a tile shows where the card will go; on release a card of "Data model" lies there, selected,
   in its folder's colour.
2. **Reading a board of cards.** On "Diagram gallery", the 14 cards are tiles: the whiteboard
   icon at the top left, "Checkout flow" in large type at the bottom, "Whiteboard" under it. No
   picture loads.
3. **Moving a card.** The user drags a card by its middle: it moves alone, as a box would; the
   sticky lying over it stays where it is.
4. **Colouring a card.** The user selects a card and picks Green: the tile takes the green fill,
   and its icon and type word turn green.
5. **A new page from a drawing.** Move to new page (Ctrl+Alt+F) on twelve bricks: a card takes
   their place, in the folder's colour, its name open for typing in the tile.
6. **Going in and out.** Zooming into a card until it fills 70 % of the screen opens its page, the
   contents appearing where the tile was as it fades out; zooming out returns to it. A double
   click on the tile opens the page; on its name, it edits the name.
7. **Arrows and size.** Arrows end on a card as on a box; a card is resized freely.

## Key functionality

1. **A brick type: the card** (`SHAPE_CARD = 9`). A card has a box, a fill, a colour, a lock, an
   order and its page's region (`inside`), and its text is its page's title, kept in step as
   today. It has no border setting, no text settings, no shape settings and no contents.
2. **The tile.** The box is drawn as a rectangle with a rectangle's default corners (radius 8),
   filled with its colour's light fill, a 1.5 border in a shade between the fill and the colour.
   Inside, 18 from the edges: the page type's icon at the top left (28 high, in the colour), the
   page's name at the bottom left (18, semibold, in ink, one line or two when the tile is tall
   enough, cut with "…"), and the type's word under it (12, in the colour's text shade). White
   draws a white tile with its icon and word in grey. Below a readable size the texts go, then
   the icon, leaving the coloured box.
3. **The same for every type.** The icon and the word come from a table by page type, with one
   row today (whiteboard, "Whiteboard"); the layout does not change.
4. **A block, not a frame.** A card lies in the bricks' stacking order (not behind them), is met
   anywhere in its box, carries nothing when moved, and has no title above it. Its name is never
   drawn by the board's texts: the tile writes it, as an icon's name is never drawn.
5. **Dropped from the tree.** A page dragged from the tree (or any list of pages) onto the board
   shows a tile under the pointer, at the card's size at the zoom, and makes a card there on
   release (320 × 200), selected. The page shown, and the first page (the board itself), make
   none, as today.
6. **Its tab.** Selecting a card shows a Card tab: its colour (the eight fills), Open, Lock,
   Arrange, Delete. Delete removes the card, never its page.
7. **The zoom.** The swap in keeps its rule (past 70 % of the screen) and its geometry: the
   contents land on the tile's inner box (what `thumbRect` gave). After the swap the tile, not a
   thumbnail, fades out over the contents in `ENTER_FADE_MS`. Out, unchanged.
8. **The colour of a new card:** its page's folder colour. The cards made before keep their fill.
9. **The cards of before.** A migration turns every frame bound to a page (`shape` frame,
   `inside` > 0) into a card, and its chunks are baked again. Make a frame a card (Ctrl+Alt+F on
   a plain frame) turns the frame into a card after moving what it held to the new page.

## Technical requirements and design

- **Contracts (TS and Rust):** `SHAPE_CARD = 9`, `MAX_SHAPE` with it. A chunk stores the shapes
  from the stroke up in its "apart" bit and two shape bits (stroke 0, image 1, icon 2): the card
  takes 3, so the chunk's format and version do not change. The checks allow `inside` on a card
  only (a frame's stays refused past the migration), and refuse a card with no `inside`. Shared
  fixtures gain a card.
- **Server:** a migration (`UPDATE brick SET shape = 9 WHERE shape = 5 AND inside > 0`) with the
  chunks marked for baking; every place that reads "a frame with an inside" as a card reads the
  card's shape instead: the description's cards (`portals`), `notebook.rs` (the cards' titles
  kept with the pages', a page's cards on deletion), the thumbnails, the far-zoom tiles
  (`raster.rs`, a card painted as a rectangle in its fill, no title bar), the agents' tools and
  their outline ("card").
- **Front, drawing:** the GPU draws a card's box as a rectangle (its fill, border and corners);
  `board-portals.ts` draws the icon and the texts over it, laid out by `card-tile.ts`, in a
  container the view places and scales, rebuilt only when the card's size, colour or name change,
  its texts painted again only at steps of the zoom. No thumbnail is loaded on the board.
- **Front, behaviour:** the insides table reads cards by shape; the selection treats a card as a
  box (no contents carried, no frame band); the texts (`board-texts.ts`, `html-texts.ts`) skip a
  card's text as an icon's; the rename field lies on the tile's name; the drop preview
  (`board-page.tsx`, `cardDropOf`) draws the tile.
- **Performance:** no PNG request and no texture per card; one small container per card on
  screen; nothing rebuilt per frame.

## Acceptance criteria

1. Dragging a page from the tree onto the board shows a tile while dragging and makes a card
   there, selected, in its folder's colour; Undo removes it.
2. On the diagram gallery, after the migration, every card is a tile with its icon, name and
   "Whiteboard", and the board asks for no thumbnail.
3. Dragging a card moves it alone; a brick over it stays; a click anywhere on it selects it.
4. Its colour changes the tile's fill, border, icon and word at once, and Undo puts them back.
5. Zooming into a card opens its page with no jump; zooming out returns to it.
6. Move to new page makes a card in the folder's colour with its name open for typing in the
   tile.
7. `pnpm check:full` passes; the bench's portal and page scenarios are no worse than the
   baseline.

## Out of scope

- A note's whiteboard card, which keeps its thumbnail (`page-thumbs.md`).
- Page types other than whiteboard; only the table that will hold them.
- Stopping the server's thumbnail baking.
- A choice of icon per page.

## Open questions

1. Existing cards are white: keep them white (grey tiles), or give them their folder's colour in
   the migration? Proposed: their folder's colour.
2. Should a card keep the insides' fractal (drawing its page inside it at a scale,
   `insides.md`)? Proposed: no, a card is a link and its `insideScale` is ignored.

## Validation

- Unit (web): the tile's layout and its colours, the name's fitting, the type table, a card's
  colour when made, the hit test of a card, the texts skipping it, the insides table by shape.
- Integration (server): the migration turns a frame with an inside into a card and keeps a plain
  frame; a card refused with no inside; a page's title kept on its cards; the description lists
  cards by shape.
- E2E: a page dragged from the tree makes a card; the gallery's cards are tiles with their names
  inside and no title above; a card moved alone; zoom in and out of a card.
- In the app: the gallery at 40 % and 100 %, a drop from the tree, a card renamed and recoloured.
- Bench: the portal scenarios, with `-g`, only once the user asks.

## As built

- **The overlay is drawn above every brick.** The GPU draws a card's box in the stacking order (the
  shader's rectangle, its corners rounded 8); its icon and texts are a Pixi layer over the bricks
  (`board-portals.ts`), so a brick laid over a card covers its box but not its name.
- **The conversion runs at startup, not in SQL.** The migration `20270109000000_page_cards.sql`
  only lets the brick table hold shape 9. `changes::cards_from_frames`, called when a board is
  opened, turns the frames bound to a page into cards and logs each change, so that their chunks
  are baked again. A second start finds none. Each card is hand-sized, so that a long title never
  grows it.
- **A frame and a card turn into one another.** The change rule that keeps a frame a frame lets it
  become a card and back (Ctrl+Alt+F, its undo, a page deleted and its undo), in both languages.
- **The gallery's colours.** The diagram gallery's cards take the Diagrams folder's colour (Blue),
  the notes' cards the Notes folder's (Amber).
- **The server's thumbnails stay.** The server still bakes a page's thumbnail, painted without
  the pages it holds (a card in it is a box in its fill), so a change in a page no longer bakes the
  pages that show its card again. The front loads none.
- **The texts fade one at a time.** Under 6 px on the screen the type word goes first, then the
  name; the icon goes under 8 px.
- **The drop preview is the tile.** The tree names the dragged page in the drag's types
  (`pageDragType`), as its data can be read only at the drop, so the board draws the page's tile,
  in its folder's colour and at the zoom, under the pointer.
- **A double click renames on the name's lines alone.** The type word and the tile's edges open the
  page.
- **A card has its own bar and inspector.** The selection bar offers its colour alone, the inspector
  its colour, Open page and Arrange, under the heading "Card".
