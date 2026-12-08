# The selection: pointing at bricks, moving and resizing them

- **Status:** Approved (Erik Tellier, 2026-12-07)
- **TODO.md item:** None.
- **Depends on:** the live layer (`docs/specs/live-layer.md`, done), whose editing API
  (`board-editor.ts`) every change here goes through. Third step of the V0 (a board close to
  eraser.io): A1, the brick's model; A2, the live layer; **A3, the selection**.

## Objective

A board can change, but only from the console (`window.__board`). This step gives it its first
editing interface, on the board itself: a person **hovers** a brick and sees it, **selects** one
or several (a click, Shift and a click, a rectangle dragged over the empty board), then
**moves** them (dragging, or the arrow keys), **resizes** one (its eight handles) or **deletes**
them. The selection is drawn as the design draws it (`.design/project/Brique.dc.html`, "États":
the hover's halo, the frame, the eight handles, the size). Moving the view changes with it: the
board scrolls with the wheel and the trackpad as on eraser.io, and zooms with Ctrl and the wheel
or a pinch. A board of a million bricks stays as fluid while a person drags a thousand of them.

## Use cases

1. **A person points at a brick:** a halo shows the brick under the pointer, the one drawn on
   top where several overlap.
2. **A person selects:** a click selects a brick (and only it), Shift and a click adds it to the
   selection or takes it out; a rectangle dragged from the empty board selects every brick it
   holds; a click on the empty board, or Escape, empties the selection.
3. **A person moves the selection:** dragging one of its bricks moves them all, drawn at every
   frame; the arrow keys move them by 1 unit, 10 with Shift. The change is saved as the live
   layer saves any (`docs/specs/live-layer.md`), and other pages see it.
4. **A person resizes a brick:** dragging one of the eight handles of a brick selected alone
   resizes it, its opposite side or corner staying in place, its size shown under it.
5. **A person deletes the selection:** Delete or Backspace.
6. **A person moves around the board:** the wheel and the trackpad scroll it, Ctrl and the wheel
   or a pinch zoom toward the pointer, Space and a drag or the middle button drag it.

## Key functionality

1. **Hover.** The brick under the pointer (the topmost: drawn last) gets a halo, 3 px of
   `#BFD3FB` around its rounded rectangle, constant on screen at any zoom; none while a drag is
   under way, none on a brick selected. A brick is under the pointer when the pointer is within
   its rectangle (the rounded corners left aside).
2. **Selecting.**
   - A click on a brick selects it alone; Shift and a click toggles it in the selection.
   - Pressing on a brick not selected selects it (alone, or added with Shift) and a drag that
     follows moves the selection; pressing on a brick selected keeps the selection, so a drag
     moves it all, and a click without moving selects that brick alone.
   - A press on the empty board that moves draws a **selection rectangle** (`#2563EB` at 8 %
     opacity, a 1 px `#2563EB` border: the design does not draw it, the selection's colour is
     kept); released, it selects every brick it wholly holds (added
     to the selection with Shift). A press on the empty board that does not move empties the
     selection.
   - Escape empties the selection. The selection belongs to the page: not saved, not seen by the
     other pages, emptied by a reload.
   - At most **1 000 bricks** are selected (see Open questions): a rectangle holding more selects
     the 1 000 drawn last.
3. **Drawing the selection**, in screen pixels over the board, the same at any zoom:
   - a brick selected alone: a **frame** 4 px outside its rectangle, 1.5 px of `#2563EB`, corners
     rounded by 10 px (its 8 plus the offset, scaled with the brick's below zoom 100 %); **eight
     handles**, 8 × 8 px, white, a 1.5 px `#2563EB` border, corners rounded by 2 px, centred on
     the frame's corners and the middles of its sides; and its **size** under it, 20 px below its
     bottom edge, centred: "160 × 64" (whole units), 11 px white Inter on a `#2563EB` label 72 × 20 px
     (wider when the size needs it), 4 px corners;
   - several bricks: each one's frame without handles, and a **common frame**, 4 px outside the
     rectangle that holds them all, without handles or size.
   - Below the bricks' level (the preview drawn, under 1/64 px per unit), the frames are drawn
     on, the handles left out, and the pointer neither hovers nor selects; a selection made
     before stays.
4. **Moving.** A drag of the selection moves every brick of it by the pointer's move, in board
   units, from the press (not frame after frame, so no error builds up); it starts once the
   pointer has moved 3 px, a smaller move being a click. Each frame of the drag is one
   `apply` of the editing API, one update a brick (`x`, `y`), drawn at the next frame. The arrow
   keys move it by 1 unit (10 with Shift) a press, repeated while held. A brick never leaves the
   board's extent (`BOARD_EXTENT`): the move stops at its edge.
5. **Resizing.** The eight handles of a brick selected alone resize it: a corner moves two
   sides, a side's middle one; the opposite side or corner stays in place. Each side stays
   within the brick's limits (40 to 2 047 units), the move stopping there rather than flipping
   the brick. The size label follows. Shift keeps the width to height ratio when a corner is
   dragged. A handle reacts within 4 px of its centre, over the brick's move.
6. **Deleting.** Delete or Backspace deletes the selection, one `apply` of every delete; the
   selection is then empty.
7. **The others' changes.** A brick selected that another page moves keeps its frame, which
   follows it; one another page deletes leaves the selection. A drag under way wins over the
   others' changes to its bricks until it ends (the last saved wins, as the live layer says).
8. **Moving the view** (replacing `docs/specs/whiteboard-engine.md`, functionality 3 and 4):
   - the wheel and the trackpad's two fingers **scroll** the board (vertically, and horizontally
     with Shift or a sideways scroll);
   - Ctrl and the wheel, or a trackpad pinch (a wheel with `ctrlKey`), **zoom** toward the
     pointer, as the wheel does today;
   - Space and a left drag, or a middle button drag, **drag** the board, the cursor a grab hand;
     the left button alone no longer drags it.
9. **Cursors:** the arrow over the board and the bricks; the move cursor while dragging a
   selection; the resize cursor of a handle's direction over it and while dragging it; a grab
   hand with Space held, grabbing while dragging.
10. **Keyboard focus:** the board takes the keyboard when the page opens and when it is clicked
    (Escape, the arrows, Delete, Space); a key typed in a field of the page later (the inspector)
    is not the board's.

## Technical requirements and design

### What the page knows of its bricks

- **Hit testing** (`hit-test.ts`): the brick under a board point, from the bricks the page holds
  on the CPU: each loaded chunk's instances (`BakedChunk.instances`, positions from the chunk's
  origin) and the live layer's bricks, ranked as drawn (a chunk's order base plus its index; a
  live brick its own rank), a hidden baked copy (size zero) left out. A brick overlapping the
  point lies in its chunk or in those left of, above, and above-left of it (a brick is at most
  2 047 units, a chunk 32 768): four chunks scanned at most, about 75 000 bricks in the densest
  case (18 764 in one chunk of the seeded million), under 1 ms. No index is built for it: a chunk is scanned as it is.
- **The rectangle's bricks:** the same chunks' and live bricks whose rectangles lie wholly within
  it, in the chunks it meets (a brick wholly within has its corner, so its chunk, within it),
  ranked; the 1 000 drawn last kept.
- **A brick's fields** for a move or a resize: the editing API gives them (`fieldsOf(id)`: the
  live brick's, or the baked copy's from its chunk, as `bakedFields` reads them now).
- Only the loaded chunks are known: a brick whose chunk is not on the GPU is neither hovered nor
  selected, as it is not drawn.

### Front

- **Selection** (`selection.ts`): the ids selected (an ordered set), the brick hovered, the
  gesture under way (none, the view dragged, a rectangle, a move, a resize, with what it started
  from); it calls the editing API and tells the renderer when to draw. Pure logic, tested
  without a GPU: given the bricks and a pointer's events, the changes it applies.
- **Controls** (`board-controls.ts`): the pointer, the wheel and the keyboard, read and passed on
  as gestures (press, move, release with the buttons and keys held; scroll; zoom; key); the
  selection decides what a press does. Pointer capture as now, so a drag goes on outside the
  canvas.
- **Drawing the selection** (`selection-overlay.ts`): one PixiJS `Graphics` over the board,
  above the texts, in screen pixels, built again only when the selection, the hover or the view
  changed (not every frame otherwise); the size label a Pixi `Text` in Inter, drawn at once. A
  thousand frames is a thousand rounded rectangles: under 1 ms to build.
- **Moving and resizing** go through `BoardEditor.apply` only: the live layer draws, saves, and
  bakes as it does for any change; a drag of 1 000 bricks applies 1 000 updates a frame, saved
  ten times a second (the queue keeps each brick's last state).
- The development hook stays: `window.__board` with `?stats`; the tests drive the selection with
  the real mouse and keyboard.

### Tests and benchmark

- Unit (web): hit testing (the topmost, a hidden copy, a live brick, the neighbouring chunks),
  the rectangle's bricks and the cap, the selection's gestures (click, Shift and a click, a
  rectangle, a move from its press, a resize at each handle within the limits, the keys, the
  others' changes), the controls (wheel, Ctrl and the wheel, Space and a drag, the middle
  button).
- End-to-end: the drawn selection's pixels, a move, a resize and a delete kept after a reload,
  the rectangle, the view scrolled and zoomed.
- Benchmark: the gestures the engine's benchmark plays (`board.bench.ts`) send Ctrl with the
  wheel to zoom and the middle button to drag, as a person now would; it adds a drag of 1 000
  selected bricks and a hover sweeping a million loaded bricks.

## As built

Where the build departs from the design above, the departures in short:

- Ctrl and the wheel and a pinch both arrive as a wheel with `ctrlKey`: a delta under 50 px (in
  pixels) is taken for a pinch, zooming faster per pixel (as before), a larger one for a mouse's
  notch, zooming as the wheel did. The bench's scripted zoom is a pinch now, 1.6 px a frame
  (the same zoom as its 8 px of wheel before).
- The frame's line runs from 4 to 5.5 px outside the brick; the handles are centred on its
  middle (4.75 px out). Its corners: 10 px at zoom 100 % and over, scaled below.
- The selection holds the live layer's keys (`#id`, or a created brick's reference).
- `window.__selection` joins `window.__board` with `?stats`; the selection's `drawnVersion`
  tells the bench that a hover was drawn.
- The JavaScript loaded first grows from 168 to 206 KB gzipped (PixiJS's Graphics and Text).
  It cannot be loaded later: PixiJS sets its render pipes up when the renderer starts, and a
  Graphics whose code arrives after that is refused by WebGL. The engine's criterion 13 (26
  frames while loading) drops 2 frames in some runs, before A3 as after (docs/bench/2026-12-07.md).
- The end-to-end helper `viewAt` waits for every chunk loaded rather than for E2E_SQUARES drawn:
  the tests' own bricks are on the board too.
- **The frames have a Graphics of their own, moved rather than built again** (2026-12-08). A
  thousand rounded rectangles cost under 1 ms to describe, but PixiJS lays their strokes out in
  triangles at the render (`buildLine`, `buildContextBatches`, then the batch's attributes packed),
  whenever the Graphics changed: dragging 1 000 selected bricks at 100 % on 1 000 000, a CPU
  profile of 10 s gave 5.8 s to `gl.render`, 4.3 s of it laying out the overlay and 1.25 s
  packing it, the frame's `draw()` 25.7 ms a frame under the profiler; 0.5 to 7.9 % of the frames
  dropped (html-texts.md, criterion 8). At a tenth of the zoom (criterion 10) the corners are a
  tenth as round, far fewer triangles: 0.2 % dropped. Now each frame and the common frame are in
  their own Graphics, the halo, the open text's border, the handles, the brick drawn and the
  selection rectangle in the other; when every frame moved by the same offset since it was built,
  their sizes and corners the same (a drag, a pan: `framesMoved`), the Graphics is only moved.
  A zoom, a resize, or a brick added to or removed from the selection builds it again. The same
  drag then: `gl.render` 0.36 s in 10 s, `draw()` 1.6 to 1.9 ms a frame, 0.2 to 0.3 % dropped.
  The chunks' buffers sent again and the live mesh's upload, also suspected, are not the cost:
  every `bufferSubData` together is 0.03 s in those 10 s once the frames are moved.

## Acceptance criteria

1. **Given** loaded chunks and live bricks, **when** a board point is tested, **then** the brick
   drawn on top there is found, a hidden baked copy never, one overhanging from the chunk left
   of or above the point's included. — _unit (web)_
2. **Given** a rectangle over bricks, **when** it is released, **then** the bricks wholly within
   it are selected, added to the selection with Shift, the 1 000 drawn last when it holds more.
   — _unit (web)_
3. **Given** a selection, **when** a brick of it is dragged by (dx, dy) screen pixels at zoom
   z, **then** every brick of it is moved by (dx / z, dy / z) units from where it was at the
   press, through one `apply` a frame, and a press released within 3 px moves nothing. —
   _unit (web)_
4. **Given** a brick selected alone, **when** each of its eight handles is dragged, **then** its
   opposite side or corner stays in place, its sides stay within 40 and 2 047 units, and Shift
   on a corner keeps its ratio. — _unit (web)_
5. **Given** a selection, **when** Escape, an arrow (with or without Shift), Delete or
   Backspace is pressed, **then** it is emptied, moved by 1 or 10 units, or deleted. —
   _unit (web)_
6. **Given** the board, **when** the wheel scrolls (with or without Shift), with Ctrl, a pinch,
   Space and a left drag, or a middle drag, **then** the view scrolls, zooms toward the pointer,
   or is dragged, and a left drag on the empty board draws a rectangle. — _unit (web)_
7. **Given** a board of 1 000 bricks at zoom 100 %, **when** a brick is hovered, then clicked,
   **then** its halo, then its frame, its eight handles and its size label are drawn at the
   design's places and colours, to the pixel within the tolerance of the brick's tests. —
   _end-to-end_
8. **Given** that board, **when** a brick is dragged, another resized by a corner, two selected
   with a rectangle and deleted, **then** each is drawn so at the next frame, still so after a
   reload, and a second page shows it within 3 s. — _end-to-end_
9. **Given** that board, **when** the wheel scrolls, then zooms with Ctrl, **then** the view
   scrolls by the wheel's pixels, then zooms toward the pointer, and no brick is selected. —
   _end-to-end_
10. **Given** 1 000 000 bricks loaded, **when** the bench sweeps the pointer over the board for
    10 s (a hover a frame), then drags 1 000 selected bricks for 10 s, **then** the median frame
    interval is at most 17 ms and at most 1 % of the frames are dropped, the halo and the moved
    bricks drawn at the frame after each move. — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criterion 10, the live layer's 10 and 11 and the brick's 8 and 9, in
  Edge, on mains power.
- Live check: `pnpm seed --count 10000`, `pnpm dev`, open `http://localhost:4311/`: hover, click,
  Shift and a click, a rectangle, a drag, a resize, Delete, the arrows, Escape; the wheel
  scrolls, Ctrl and the wheel zoom, Space and a drag move the view; a second window shows the
  changes within 3 s.

## Out of scope

- Editing a brick's text (a double click or Enter, as the design shows), the inspector and its
  style controls, the toolbar (its selection and hand tools, V and H), creating bricks, copying,
  duplicating: the editing steps after A3.
- Undo and redo; resizing several bricks together; rotating; snapping to a grid, to other
  bricks, or guides; aligning and distributing.
- Arrows and their anchors; the other shapes (ellipse, diamond, note, zone, frame).
- Touch screens: one finger dragging, two pinching.
- The order chosen by a person (bring forward, send backward): a brick keeps its rank.

## Open questions

1. **The cap on the selection.** A rectangle over a zoomed-out board could hold a hundred
   thousand bricks: moving them would send a hundred thousand updates a frame. Options: 1 000
   (the count the live layer's bench drags at 60 frames a second); 10 000, measured first;
   none, the drag then slowing down. Decided at approval: 1 000 in A3, raised once measured.
2. **Bricks wholly within, or touched by, the rectangle.** Excalidraw and eraser.io select the
   shapes wholly within it; Figma those it touches. Decided at approval: wholly within, Alt for
   those it touches later if asked.
3. **Moving past the bricks not yet loaded.** A selection dragged far, into chunks not yet
   loaded, is drawn live wherever it goes; the bricks it passes over are drawn once their chunks
   arrive, as now. Nothing to do; noted for the end-to-end tests, which stay within loaded
   chunks.
