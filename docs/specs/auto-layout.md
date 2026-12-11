# Automatic layout: a frame that arranges linked bricks as a tree, in layers or around a centre

- **Status:** Built
- **Depends on:**
  - container layout (`docs/specs/container-layout.md`, done): a frame's layout, applied in the
    change itself, innermost first; automatic layout adds three modes to it;
  - free anchors (`docs/specs/free-anchors.md`): not needed, but an arrow hosted on another is not a
    link between bricks and is ignored here;
  - arrows and quick connect (`docs/specs/arrows.md`, `docs/specs/quick-connect.md`, done): the
    links are the arrows between the frame's children, and Ctrl+Arrow adds a linked child.
- **Place in the plan:** the third of the five diagram mechanisms validated on 2026-12-11
  (container layout; free anchors; **automatic layout**; shape settings; rich text), chosen after
  their POCs: https://claude.ai/artifact/H8qiTnJL9sEHYCSnjW9Agk, artboard "3 · Disposition
  automatique".
- **Design:** the POC's artboard is the render proposal: the same ten bricks scattered, then as a
  tree, in layers and around a centre, a click adding a child and the graph arranging itself.

## Objective

An org chart, a mind map, a flowchart, a dependency graph, a state machine: bricks linked by
arrows, whose whole value is in being laid out cleanly. Today each brick is placed by hand, and
adding one child to an org chart means moving half of it.

This step adds three **graph modes** to the frame's layout: **Tree**, **Layers** and **Radial**. A
frame set to one of them places its children from the arrows between them, and places them again
at every change, as a Column does. Adding a child by Ctrl+Arrow rearranges the graph at once.
Shift+A's wrap, extended with a key per mode, turns a scattered selection into an arranged one.

## Use cases

1. **A person arranges a mess:** they select twelve linked boxes and press Shift+T. A frame set to
   Tree wraps them, the root (the box no arrow points to) at the top, each parent centred over its
   children.
2. **A person grows an org chart:** with "Marketing" selected, Ctrl+Down adds a linked child under
   it, its text open. The tree makes room and the siblings spread.
3. **A person draws a mind map:** a frame set to Radial: the centre in the middle, the branches on
   rings around it. A child added to a branch takes its place on the next ring.
4. **A person lays out a flowchart:** a frame set to Layers puts each step one layer right of the
   steps before it and orders each layer to cross as few arrows as it can. A loop back to an earlier
   step is drawn backwards without breaking the layers.
5. **A person takes over by hand:** they set the frame's layout to None. The bricks stay where they
   were placed and move freely again.

## Key functionality

1. **The modes.** A frame's layout gains **Tree**, **Layers** and **Radial**, next to Column, Row
   and Grid. Their settings reuse the layout's:
   - **Gap:** the space between siblings (Tree, Layers) or the ring step (Radial), from 16 to 64.
   - **Padding:** as for the other modes.
   - **Direction** (Tree and Layers): down or right.
2. **The graph.** The frame's children are its contents (as for Column). Its links are the arrows
   whose two ends are anchored to children; an arrow from A to B makes B follow A. Other arrows,
   free ends and hosted ends are ignored.
3. **The roots.** The children no link points to, in their reading order. In a loop with no such
   child, the child read first. Children with no link at all are placed after the graph, in a row.
4. **Tree.** Each child is placed under (or right of) its parent: the first link that reaches it,
   in reading order, is its parent's. Leaves take their turn along the line, each parent centred over
   its children, levels a gap and a half apart, each level as tall as its tallest brick. Several
   roots make several trees side by side.
5. **Layers.** Each child is put one layer after the furthest of the children linking to it (links
   that close a loop are reversed for this count only). Within a layer, children are ordered to
   cross as few links as possible (four passes of the barycentre method), then placed in a column
   per layer.
6. **Radial.** The first root in the centre, each level on a ring around it, each child within its
   parent's angle, the angle shared by the number of leaves under each child.
7. **The frame fits** its children both ways, its corner kept where it is, so the graph grows from
   where it was.
8. **The arrows follow.** The links' ends are set to the sides the mode faces: a parent's bottom
   to a child's top in a Tree going down, right to left in Layers, the nearest sides in Radial. The
   links' routes are set to Elbow in Tree and Layers and to Straight in Radial. These are ordinary
   arrow updates in the same change.
9. **When it applies:** as for Column (`docs/specs/container-layout.md`, item 5), and also when an
   arrow between two children is drawn, deleted or reversed.
10. **The bricks glide.** When a change rearranges a graph, its bricks glide from their old places
    to their new ones over 200 ms, on screen only: the change is saved at once with the final
    places.
11. **Adding a child.** On a child of a graph frame, Ctrl+Arrow in the mode's direction adds a
    linked child (as quick connect does), and the graph is arranged again. Across the direction it
    adds a sibling linked to the same parent.
12. **Dragging.** A child dragged inside a graph frame is placed back on drop: a graph has no slot.
    Dropped outside the frame, it leaves it, and its links stay as arrows.
13. **Keys.** Shift+T, Shift+Y and Shift+R wrap the selection in a frame set to Tree, Layers or
    Radial, or set the selected frame to it (as Shift+A does for Column). One undo step.
14. **The inspector.** The Layout row gains Tree, Layers and Radial; Direction shows for Tree and
    Layers.
15. **The gallery.** The org chart becomes a Tree frame, the mind map a Radial frame and the
    checkout flow a Layers frame.

## Technical requirements and design

### Data and API

- **`brick.layout`** keeps its 13 bits and gains two:
  - bit 13: the mode's high bit, so the mode reads `bits 0–1 | bit 13 << 2`: 4 Tree, 5 Layers,
    6 Radial;
  - bit 14: the direction (0 down, 1 right).
    The gap's index keeps its five values, read as 16, 24, 32, 48, 64 for the graph modes. The rule
    is extended in `brick_rule` / `brickRule`. No migration: the column is an INTEGER.
- **The chunk** carries the layout as today (format 16).
- **`graph-layout.ts` / `graph-layout.rs`** in the contracts: `arrangeGraph(mode, frame, children,
links) → { frame box, child boxes, link sides }`, pure, written once per language, checked by
  shared fixtures (`packages/contracts/fixtures/graph-layouts.json`). The server's copy arranges
  the gallery.

### Front

- **`layouts.ts`:** a frame in a graph mode calls `arrangeGraph` with the arrows between its
  children (`arrowsAnchoredTo` of each child, kept when both ends are children). It appends the
  bricks' moves and the arrows' updates (sides and route) to the batch. An arrow change whose ends
  are both in a graph frame marks that frame touched.
- **The glide:** after a change rearranges a graph, the moved bricks join the live layer for
  200 ms, their places eased from old to new at each frame, then leave it. A new change during the
  glide ends it.
- **Quick connect** (`quick-connect.ts`): in a graph frame, Ctrl+Arrow makes the linked child as
  today and the layout places it.
- **Keys** in `board-engine.ts` next to Shift+A; the inspector's rows in `inspector.tsx`.

### Performance

- A graph is arranged once per change that touches it: a Tree of 500 in well under 2 ms, Layers
  of 500 with its four passes under 10 ms.
- The glide moves at most the graph's bricks in the live layer, as a selection drag does.
- The bench gains one scenario: Ctrl+Down on a leaf of a Tree of 300, timed from the key to the
  tree drawn, on 1 000 000 bricks.

## Tests and benchmark

- **Unit (contracts, both languages):** `arrangeGraph` over the shared fixtures: a tree, several
  roots, a loop, lone children, layers with a backward link, crossing reduction on a known case,
  radial angles; the layout's new bits and their checks.
- **Unit (web):** a batch adding a child to a Tree; an arrow drawn between two children; the
  arrows' sides and routes set; the glide's start and end; Shift+T/Y/R.
- **Integration (server):** a graph layout stored; the gallery's graphs arranged by the Rust copy.
- **E2E** (`board-graph.spec.ts`): Shift+T on six linked boxes (saved places); Ctrl+Down adds a
  child and the tree spreads; Layout set to None leaves the bricks; undo of each.
- **Bench:** the scenario above.

## Acceptance criteria

1. A frame can be set to Tree, Layers or Radial; Shift+T, Shift+Y and Shift+R wrap a selection in
   one.
2. Its children are placed from the arrows between them, and placed again when a child or a link
   is added, removed or changed.
3. Ctrl+Arrow on a child adds a linked child and the graph is arranged again.
4. The links' ends and routes follow the mode.
5. The bricks glide to their new places, and the change is saved at once.
6. Each change is one undo step, saved and read back after a reload.
7. The gallery's org chart, mind map and checkout flow use the modes.
8. `pnpm check:full` passes, and the bench passes with its new scenario.

## Out of scope

- A one-shot "arrange" that leaves no layout on a frame (setting the layout back to None does it).
- Force-directed layouts, orthogonal routing between layers, edge bundling.
- Pinning one child by hand inside a graph frame.
- Arrows hosted on arrows as links.

## Open questions

1. **A graph layout is a frame's layout mode**, kept and applied at each change, rather than a
   one-shot action on a selection. Adding a child arranges the graph, as in the POC. The cost: the
   graph lives in a frame (its border can be set to None).
2. **The bricks glide on screen while the change is saved at once.** The other way, saving at the
   end of the glide, would make undo and the server wait.
3. **The keys:** Shift+T (tree), Shift+Y (layers, the letter next to T) and Shift+R (radial), next
   to Shift+A for Column. All three are free; Shift+L is not used, Ctrl+Shift+L being the lock.
4. **A child has one parent in a Tree**, the first link reaching it; other links to it are drawn
   but do not place it.

## Validation

Approved by the user on 2026-12-11 ("Approve all four", with the other three remaining diagram
mechanisms), with the choices of the open questions as proposed.

## As built

- **The contracts** are `board.graph.ts` and `graph.rs` (not `graph-layout.*`), exporting
  `arrangeGraph` / `arrange_graph` and `graphRoute` / `graph_route`. The shared fixtures are
  `packages/contracts/fixtures/graph-layouts.json`, ten cases, matched bit for bit by both
  languages. The layout's bits are as specified: the mode's high bit is bit 13, the direction bit
  14, and `MAX_LAYOUT_VALUE` is 2^15 − 1.
- **Tree:** a child's parent is the first node that reaches it breadth first from the roots in
  their reading order, which is the spec's "first link reaching it" for every tree drawn top down.
- **Radial** starts at the top and goes clockwise. A node's children are taken in the order of
  their angles around the root, not in reading order: once placed they keep that order, so
  arranging the graph again leaves it as it is. In reading order, a mind map turned at each
  change. Around a centre a link's sides are chosen with each axis weighed by the room the two
  boxes take on it, so wide boxes stacked with an offset face each other top to bottom and no link
  crosses a box.
- **Glide:** the bricks a graph layout moves are drawn at their old places, then eased (cubic ease
  out) to their new ones over 200 ms by the renderer's frames. The change queue saves their
  final places at once. A new batch ends the glide first.
- **Ctrl+Arrow in a graph frame** creates the copy and its link in one step. Along the direction,
  the link comes from the brick. Across it, the link comes from the brick's parent. Around a
  centre, every arrow adds a child.
- **A brick known by two keys:** a brick created on the page keeps its reference in the live
  layer while the arrows saved since name it by its id. The layout world gains `keysOf`, and a
  graph's children are matched to its links under every key. Without it, a tree created on the
  page lost its links once saved, and its bricks fell into the row under the graph.
- **The gallery:** the org chart is a Tree going down, gap 32. The mind map is Radial, gap 32, its
  links straight. The checkout flow is Layers going down, gap 24. In the flow, "Signed in?" now
  leads to "Use the saved address" (yes) or "Sign in" (no), both then to a new "Choose a delivery
  slot" step: otherwise the "yes" arrow skipped a layer and ran through "Sign in". A server test
  checks that the front, arranging the gallery's three graphs again, moves nothing.
- **Bench:** a frame holds 2 047 units at most and a box 40 at least, so the Tree of 300 is lean: a
  root and 30 branches of 10 boxes, 30 leaves side by side, 11 levels deep. Ctrl+Down on a leaf,
  to the child drawn: median 18 ms (14–47 ms, 10 runs) on 1 000 000 bricks.
