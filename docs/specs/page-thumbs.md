# Page thumbnails: every whiteboard page has its picture

## Status

Built (2026-12-13). Approved (2026-12-12), option A. Fixes the empty whiteboard card in a note
(docs/handoff/mcp.md, Task 2).

## Depends on

- `portals.md`: the insides' thumbnails, baked by the server (`thumbs.rs`) from the innermost
  outwards, kept in `inside_thumb`, served at `/v1/board/{version}/inside/{id}/{rev}.png`.
- `notebook.md`: a page is a region of the plane: the board itself for region 0, else an inside's
  region.
- `notes.md`: a note shows a whiteboard as a card `![title](page:<id>)`, its thumbnail and title.

## Objective

A whiteboard's card in a note shows the whiteboard's picture. Today it takes that picture from
the description's portals, and the server bakes a picture only for an inside some portal brick
points at. A whiteboard page made from the lists (Add page › Whiteboard), or by an agent through
the MCP, has no card on any board, so it has no picture, and its card in a note stays empty.

## Use cases

1. **A page made from the lists.** The user adds a whiteboard, draws a few boxes, then writes a
   note and inserts "/whiteboard" › that page. The card shows the boxes.
2. **A page made by an agent.** An agent creates a whiteboard, draws a diagram in it and links it
   from a note. The card shows the diagram as soon as the bake has run (about a second).
3. **A page later shown by a portal too.** Nothing changes: the portal and the note's card show
   the same picture, baked once.

## Key functionality

1. The thumbnails' bake paints the region of **every whiteboard page past region 0**, besides the
   insides portals show. A region both a page and a portal show is baked once.
2. The description carries, for each whiteboard page with a picture, its thumbnail:
   `pageThumbs: [{ region, rev, width, height }]`.
3. A note's card takes its picture from `pageThumbs` (`engine.pageThumb(region)`), not from the
   portals.

## Technical requirements and design

### The choice: which regions are baked

**A. Every whiteboard page's region (recommended).**

- The bake reads the pages (`SELECT region FROM page WHERE kind = 'whiteboard' AND region > 0`)
  and adds each region not shown by a portal to the insides it bakes, as an inside of depth 0
  lying on no board, painted on white (fill 0), its children the portals that lie in it.
- Cost when nothing changed: one more signature per page (one query on `board_chunk` over the
  region's chunks, through its index), as for a portal now. A hundred pages is about a hundred
  small queries per bake, which runs only after a bake that baked chunks.
- Cost when a page changed: its picture painted again, as a portal's is now.
- Storage: one PNG of at most 384 px per page with content (a few KB). An empty page has a row
  with no picture.
- The picture is there before anyone asks for it: a card inserted in a note shows it at once.
  The page list or the search could show it later at no new cost.

**B. Only the regions a note's card shows.**

- The bake would parse every note's Markdown for `page:<id>` links at each bake, or the notes'
  save would keep a table of the links it holds.
- It bakes less on a project with many whiteboards and few cards, but couples the bake to the
  notes' format, and a card just inserted stays empty until a bake runs, which a note's save does
  not start (only a change of bricks does).

A is recommended: it is simpler, it has no state to keep in step, and its cost is the cost
portals already pay.

### Server

- `thumbs.rs`: the bake's insides become the portals' insides and the whiteboard pages' regions.
  A page's region not shown by a portal gets a `Portal`-like entry of its own (no frame, fill 0,
  parent 0), so the depth, the children and the signature work as they do. A stored row is gone
  when its inside is neither a portal's nor a whiteboard page's (a page deleted, or turned into a
  note, which `page.kind` does not allow today).
- `store.rs`: the description gains `pageThumbs`, read from `inside_thumb` joined to the
  whiteboard pages. Its tag already changes with the thumbnails' last revision, so a new picture
  reaches the open pages.
- The picture is served by the route portals use: `/v1/board/{version}/inside/{region}/{rev}.png`.
- `paint_sharp` stays for portals only: a note's card is small.

### Front

- `client.ts`: `BoardDescription.pageThumbs`.
- `board-engine.ts`: `pageThumb(region)` reads `pageThumbs`.

## Acceptance criteria

1. A whiteboard page with no portal anywhere, holding a few bricks, shows them in its card in a
   note, within a second or two of being drawn.
2. A change in that page shows in the card after the next bake.
3. A page shown by a portal and by a note's card has one row in `inside_thumb`, one picture.
4. A deleted page leaves `pageThumbs` at once (the list is joined to the pages); its row goes at
   the next bake (its bricks stay in the region, as a deleted page's do, so an undo of the delete
   finds its picture again).
5. The bench's figures stay within their baseline's tolerance (the bake is on the loading path).

## Out of scope

- **Region 0**, the project's first whiteboard, which is the board itself: painting it means
  reading every brick of the board (a million at worst). Its card in a note stays without a
  picture (see Open questions).
- A sharp picture of a note's card on zoom.
- Pictures in the page lists or the search.

## Open questions

1. Region 0's card: leave it empty (proposed for this fix), or show the board's preview
   (`board_preview`, already baked at low resolution) in a later change?

## Validation

- A server test (`crates/applied-server/tests/`): a whiteboard page with bricks and no portal
  gets a thumbnail row and appears in the description's `pageThumbs`; a deleted page leaves it.
- An e2e test (`apps/e2e/tests/board-notes.spec.ts`): a whiteboard page made from the lists, a
  brick drawn in it, a note linking it: the card's picture loads.
- Seen in the running app; `pnpm check:full`; `pnpm bench:quick`.

## As built

- As designed. `thumbs.rs` reads the whiteboard pages' regions (`read_page_regions`) as portals
  of no frame (fill 0, parent 0) and adds them to the insides it bakes, a portal's own entry kept
  first when both show a region; a stored row whose inside neither shows goes.
- `store.rs` writes `pageThumbs` after `portals` in the description, joined to the pages, so a
  deleted page leaves the list before the bake removes its row.
- The front's `BoardDescription.pageThumbs` reads `[]` from an older API.
- Tests: `crates/applied-server/tests/page_thumbs.rs`; `board-notes.spec.ts`, "shows the picture
  of a whiteboard no portal shows in its card"; the description's keys in `controller.rs`.
- Region 0 stays without a picture (Out of scope, Open question 1).

### Since 2026-12-23: painted only for what is seen

- A signature moves with any change of a region's chunks, seen or not. The server now also remembers, in memory, what each
  picture was painted from (`Shown`): a brick locked, named, or moved and put back before the bake only brings the signature up
  to date. A server started again paints once what it no longer remembers. Nothing of it is in the file.
- **The value of a colour** is in no signature: a thumbnail kept the colour of before until something else changed in its region.
  It empties the signatures (`forget_thumbs`), and a bake under way then writes nothing: the next one paints.
- The picture's colours are chosen from its distinct looks and how many pixels have each, no longer pixel by pixel. The pictures
  are the same to the byte (31 pages of the example compared), in 2 to 70 ms for about 200.
