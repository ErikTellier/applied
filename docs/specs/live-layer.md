# The live layer: changing bricks on a baked board

- **Status:** Approved (Erik Tellier, 2026-12-07)
- **TODO.md item:** None.
- **Depends on:** the brick (`docs/specs/brick.md`, done), whose chunks, preview, drawing order
  and texts it keeps. Second step of the V0 (a board close to eraser.io): A1, the brick's model;
  **A2, the live layer**; A3, the selection.

## Objective

The board is baked: its bricks sorted into chunks, encoded, gzipped and kept for good by the
browser, which is what keeps a million bricks fluid. Nothing can change on it without baking the
whole board again (the seed). This step lets bricks be **created, changed and deleted** on a
baked board: a change shows at the next frame, drawn in a **live layer** over the baked chunks,
is saved, and the chunks it touched are baked again in the background; once the page has them,
the brick goes back into its chunk and leaves the live layer. A board of a million bricks stays
as fluid while it changes.

There is no editing interface yet: the changes come through the engine's editing API, which the
selection and the editing steps (A3 and after) will call, and which the tests and the bench call
through a development hook.

## Use cases

1. **A person's change shows at once:** a brick created, moved, resized, restyled, retexted or
   deleted is drawn as such at the next frame, its text with it, in its place in the drawing
   order; the board stays fluid, a million bricks or not, even while a brick moves every frame
   (as a drag will).
2. **The change is kept:** saved within a fraction of a second; a page opened or reloaded later
   shows it, first in the live layer, then from the baked chunks.
3. **Another page sees it:** a second page open on the board shows the change within a few
   seconds, without reloading.
4. **A developer drives it** from the tests and the bench (`window.__board`, development and
   end-to-end builds only).

## Key functionality

1. **The changes.** Three kinds, in batches applied in order:
   - **create** a brick: all its fields (position, size, fill, border, dashed, text, text size),
     within the brick's limits (`docs/specs/brick.md`, Key functionality 1); its `id` is given by
     the database, the page naming it by a temporary reference until then;
   - **update** a brick: any of its fields, the others unchanged;
   - **delete** a brick.
2. **At once on the page (optimistic):** a change is drawn at the next frame, before it is saved.
   A batch the API refuses (a value out of limits, a brick deleted meanwhile) is undone on the
   page: its bricks go back to their saved state.
3. **Saved:** the page sends its changes at most every 100 ms, one request in flight at most,
   each brick's last state only (a brick moved every frame for a second sends ten states, not
   sixty).
4. **Baked again:** the API bakes again, in the background, only the chunks the changes touched
   (the chunk a changed brick was in and the one it is in now) and the preview; the page swaps
   each chunk for its new bytes when it has them, and the bricks those changes concern leave the
   live layer.
5. **Seen by the other pages:** every open page asks for the board's description every 2 s while
   it is visible, an unchanged board answering 304; a description that changed brings the live
   changes of the others and the new chunks.
6. **Drawing order:** a changed brick keeps its rank (its chunk's, `id` order within it); a
   created brick ranks after every baked brick, in the order of creation. Once baked, a brick
   moved into another chunk takes its rank in that chunk (the order stays the engine's, chunk
   after chunk, until a person chooses it; see Open questions).
7. **Stats:** the overlay adds the live bricks and the changes waiting to be saved.

## Technical requirements and design

### Database

- **`brick_change`**, the log of changes since the board was seeded: `seq` (bigint identity, the
  board's change number), `brick_id`, `op` (0 put, 1 delete), the chunk the brick was in before
  the change (`from_cx`, `from_cy`, null for a create), the brick's columns after the change
  (null for a delete), `at` (timestamptz). Batches take an advisory lock, so a change never
  commits before one numbered lower. A batch writes its bricks and its log rows in
  one transaction; a brick's row in `brick` is its current state, as now.
- **`board`** gains `baked` (every change up to it is in the chunks); the last change, `seq`, is
  `baked` or the log's last, whichever is greater;
  **`board_chunk`** gains `rev` (the last change baked into it, 0 from the seed) and
  **`board_preview`** its own `rev`. The seed empties the log and sets them to 0; the board's
  `version` still changes only at a seed. The board's `count` may be 0 (every brick deleted).
- **`board_preview_dirty`**: the chunks each changed brick covered before and after its change,
  recorded by a bake of the changes: the preview tiles to paint again; emptied by each bake of
  the preview. The log keeps the chunk of a brick's bottom-right corner before the change
  (`from_cx2`, `from_cy2`) for it.
- The log is emptied up to `baked` at each bake: it holds only the changes not yet in the chunks.

### API

- **`POST /v1/board/:version/changes`**: a batch of at most 500 changes, checked against the contracts'
  schema (`board.change.ts` in `@applied/contracts`, shared with the page). 200 with the batch's
  `seq` and the ids of the bricks created, by reference; 400 when a change is out of limits, 404
  when it names a brick that no longer exists, 409 when the board was seeded again (a version
  that is not the current one): nothing of the batch is written then.
- **`GET /v1/board`** adds `seq`, `baked`, each chunk's `rev` and the preview's `rev`, and
  **`live`**: the changes after `baked`, folded to each brick's last state (the bricks put, the
  ids deleted), each with its `seq`. It answers 304 to an `If-None-Match` naming its current
  state (an ETag, whose parts are the API's alone: the page sends back the one it was given, and
  never makes it), on one query, as the version is checked now.
- **Chunks and preview by revision:** `/v1/board/:version/chunks/:cx/:cy/:rev` and
  `/v1/board/:version/preview/:rev.png`, immutable as now; a revision that is no longer the
  chunk's answers 404, and the page reads the description again. The in-memory cache keeps the
  current revisions.
- **Baking again** (`board.rebake.ts`): 1 s after a batch, then at most every 2 s while changes
  keep coming, in the API, one baker at a time (a PostgreSQL advisory lock, so several API
  processes never bake together): the chunks touched by the changes after `baked`, each read
  from `brick` and encoded as the seed does, written with their `rev` in one transaction with
  `baked`; a batch saved during a bake gets a bake of its own after. Then the preview, at most
  every 10 s and at the API's start: the tiles in `board_preview_dirty` painted again into
  the atlas as stored, from the bricks of their cells and of the cells left of and above them (its PNG
  decoded, the colours it lacks added to its palette while there is room, the nearest standing
  for them after), encoded again at zlib level 3; the whole atlas from every brick when nothing
  is recorded or the board grew out of it. The painting and encoding run in a worker thread, so
  the API keeps answering. Off the request path: a batch's answer never waits for a bake.
- What tells the baker is that a change was numbered, not which route made it: a page deleted
  (the boxes that read its lines), a page renamed and an agent's rename or its undo (the page's
  cards) write bricks too. Untold, the baker sees the file changed by itself, but only once no
  preview waits, up to ten seconds later.
- The seed keeps baking the whole board; a bake of some chunks gives bytes identical to the
  seed's for the same bricks.

### Front

- **Editing API** (`board-editor.ts`): `apply(changes)` draws them at the next frame and queues
  them; `pending` counts the changes not yet saved. The renderer exposes it as
  `window.__board` while the stats overlay shows (`?stats`), for the tests, the bench and the
  console; `drawn` tells whether the last frame holds every change applied, and `edits` against
  `drawnEdits` whether it holds a given one.
- **Live layer** (`live-layer.ts`): one instanced mesh over the chunks' meshes, the bricks'
  shader with a rank a brick (24 bytes, `board-bricks.ts`), in a GPU buffer that grows by
  doubling (64 bricks first), positions from the corner of the chunk at the view's centre; the
  buffer is sent whole when it changed (a thousand live bricks are 24 KB). Its ranks are written to the depth buffer as
  the chunks' are (`depth.ts`): a changed brick its baked rank, a created one after the board's
  last.
- **Hiding the baked copy:** a changed or deleted brick's instance in its chunk's GPU buffer is
  given a size of zero (its width and height; the chunk's ids, a column of the chunk format v3,
  find it), its size kept to put back if the change is undone; its text cell is built again without it. The live layer's texts are
  laid out as a cell's are (`board-texts.ts`), built again when one of its bricks changes.
- **Back into the chunks:** when the description gives a chunk a `rev` at least the `seq` of a
  live brick's last change, the page loads that chunk's new bytes and swaps its mesh once they
  are on the GPU (the old one drawn until then); a live brick leaves the live layer once every
  chunk it touched is swapped. The preview is swapped the same way. Until then, at the preview's
  zoom, the live layer is drawn over the preview (a brick under a pixel is drawn on one pixel,
  as now), and a moved brick's old place may show in the preview for up to 10 s, one 64-unit
  pixel.
- **Saving** (`change-queue.ts`): each brick's last state since the last request, gathered for
  100 ms, a request at most every 100 ms, one in flight; a network failure is retried as it was after 1, 2 then 4 s, then the
  changes are undone and the failure logged (telling the person comes with the editing
  interface); a 409 reloads the board.
- **The page goes** (`leaving.ts`, `saving.rs`): reloaded, closed or left with changes not saved, it sends one last request, which
  the browser ends without it (`keepalive`). The page cannot know whether the batch in flight was written, so this request holds it
  again (`before`), then what waited behind it. Each batch has a name (`batch`), and the server remembers the last 256: whichever
  request comes first writes it, the other gets the same answer. What waited names by its reference what the batch before it
  created. Nothing is kept on the PC to be sent later, so nothing can go over newer work.
  The formulas not sent yet come last in it, the one being typed with them (`blocks`): the entries of `POST /v1/blocks`, read by
  the same code (`set_blocks`), but that an object the page has no id for is named by its reference (`ref`, with `kind: "arrow"`
  for an arrow). They are written after the changes, each in a transaction of its own: one refused, or whose `ref` nobody knows,
  costs neither the changes nor the others, and is said in the answer (`blocks: [{} or { error }]`). They are written once by the
  batch's name, remembered apart from the batch, which may have come before without them. `changes` may be empty with them.
  The browser asks before leaving only when that request may not save it all: over 30 000 bytes, the server out of reach, or a
  brick the server is writing (a formula's block). Left all the same, it is the formulas that give way, those typed last kept
  first; the changes are always sent.
- **The desktop app's window closes, or shows another project** (`main.rs`, `leave_page`; `writes.rs`): the app tells the page that it
  goes while it is still there, and counts the requests that write it sends then. None: the window goes at once. Else it waits for
  the server to have written them, 800 ms at most (`LEAVE_WAIT`); the cross pressed again closes it at once. The window gone, the
  app still ends the writes its server was given, 10 s at most (`LAST_WRITES`), then stops: what is not written by then is lost, the
  file sound. Nothing is asked: the page stays while it sends, so no request is too large.
- **A request that writes is ended even though its page is gone** (`writes.rs`), rather than dropped with its connection.
- **A request tried again** is the same batch by the same name: one whose answer was lost is not written twice.
- **The others' changes:** a description that brings changes the page did not make applies them
  to the live layer as its own are, except that they are not sent.
- No JavaScript a brick and a frame, and no allocation in the draw loop, as now: a frame without
  changes costs what it costs today.

### Tests and benchmark

- The contracts' change schema, the API's batches, log and bakes, and the page's live layer,
  queue and swaps are tested at their levels (below).
- **Performance:** the brick's criteria 8 and 9 hold with changes under way; the bench adds a
  brick moved every frame for 10 s and 1 000 bricks changed at once on 1 000 000 bricks loaded,
  and the time a bake takes.

## As built

Where the build departs from the design above, the text above was brought up to date; the
departures in short:

- The batches' route names the version (`/v1/board/:version/changes`), the 409 coming from it.
- `seq` is derived from the log rather than kept in `board`.
- The chunk format is v3: a column of ids (uint32 deltas) after the header, 19 bytes a brick.
- The live buffer is sent whole when it changed, rather than brick by brick.
- The first request waits 100 ms too, gathering the changes of that time.
- The preview is painted again tile by tile into the stored atlas, in a worker thread, rather
  than kept in memory: a whole bake on a million bricks took about 20 s and stopped the API.
- The board's `count` may be 0.
- **What was made just before the page went was lost** (2026-12-25): all that waited behind the request in flight, and any change
  made less than 100 ms before, even with a fast server. See "The page goes". In the desktop app the change in
  flight was lost too, the app ending with its window.
  What is left: a save held more than 10 s as the app closes, a brick the server is writing (a formula's block) as the desktop
  window closes, and a server ended between a write and its answer, as its memory of the batches does not outlive it.

## Acceptance criteria

1. **Given** a change, **when** it is checked against the contracts' schema, **then** a create
   or update within the brick's limits passes and one out of them (a side under 40 or over
   2 047, a fill over 7, a text over 500 characters, a field unknown) fails, saying which field.
   — _unit (contracts)_
2. **Given** a batch of creates, updates and deletes, **when** it is posted, **then** the bricks
   and the log are written in one transaction, the created bricks' ids come back by reference,
   and a batch with one bad change writes nothing (400, 404 or 409). — _integration on
   PostgreSQL_
3. **Given** changes after the last bake, **when** the board is described, **then** `live` holds
   each changed brick's last state once (or its deletion), and an `If-None-Match` naming the
   current `seq` answers 304. — _integration on PostgreSQL_
4. **Given** changes over some chunks, **when** they are baked again, **then** the chunks
   touched (a moved brick's old and new ones) have new revisions and bytes identical to a full
   bake of the same bricks, the others keep theirs, `baked` is the last change, the log is
   emptied up to it, and the old revisions answer 404. — _integration on PostgreSQL_
5. **Given** a loaded chunk, **when** a change moves one of its bricks, **then** its baked
   instance becomes size zero, the live layer holds it at its new place with its rank, and
   undoing the change puts both back as they were. — _unit (web)_
6. **Given** a brick changed every 16 ms for one second, **when** the queue sends, **then** at
   most ten requests leave, one in flight at a time, each with the brick's last state. —
   _unit (web)_
7. **Given** live bricks, **when** a description gives their chunks new revisions, **then** a
   live brick leaves the live layer once every chunk it touched is swapped, not before. —
   _unit (web)_
8. **Given** a board of 1 000 bricks open at zoom 100 %, **when** a brick is moved, restyled and
   retexted through `window.__board`, **then** the next frame draws it at its new place with
   its new fill and text and its old place shows what lies under it; after a reload, it is
   still there; a second page open on the board shows it within 3 s. — _end-to-end_
9. **Given** a brick moved under another drawn later, **when** it is drawn live, **then** its
   text is hidden where the later brick covers it, as for a baked brick. — _end-to-end_
10. **Given** 1 000 000 bricks loaded, **when** the bench moves one brick every frame for 10 s,
    then changes 1 000 bricks at once and moves the view for 10 s, **then** the median frame
    interval is at most 17 ms and at most 1 % of the frames are dropped, and each change is
    drawn at the frame after it is applied. — _benchmark_
11. **Given** 1 000 000 bricks, **when** a change is baked again, **then** one chunk (about
    16 000 bricks) is written within 500 ms, the preview within 2 s, and the page has swapped
    the chunk back within 5 s of the change. — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criteria 10 and 11, and the brick's 8 and 9, in Edge, on mains power.
- Live check: `pnpm seed --count 10000`, `pnpm dev`, open `http://localhost:4311/?stats` in two
  windows, move a brick from the console (`__board.apply(...)`): it moves at once in the first,
  within 3 s in the second, the stats' live bricks fall back to 0 within 5 s.

## Out of scope

- Any editing interface: selection, hover, handles, dragging, the inspector, typing a text (A3
  and the editing steps); undo and redo.
- Real-time collaboration: changes pushed to the other pages as they happen (rather than every
  2 s), presence, cursors, merging two people's changes to one brick (the last saved wins).
- The order chosen by a person (bring forward, send backward), arrows, other shapes.

## Open questions

1. **The stale preview.** For up to 10 s after a change, the preview (below 1/64 px per unit)
   may still show a moved or deleted brick's old place, one 64-unit pixel, under the live layer.
   Options: bake the preview at every chunk bake (now about 1.5 s on a million bricks, tile by
   tile); hide the old pixel by drawing the background over it. Proposed: accept the 10 s in A2.
2. **The rank of a brick moved into another chunk.** Baked again, it takes its rank in its new
   chunk, so it may jump in front of or behind its neighbours when the chunk is swapped.
   Options: keep the engine's order (chunk after chunk) until the order chosen by a person; or
   bring that order forward now, a rank stored with each brick. Proposed: keep it until the
   order chosen by a person, the jump being rare (a brick crossing a chunk's edge, 32 768 units)
   and only between bricks that overlap.
3. **Polling or pushing.** The other pages learn of a change by asking every 2 s (a 304 when
   nothing changed). Server-sent events would bring it at once for one connection a page.
   Proposed: polling in A2, pushing with real-time collaboration.
