# Layers' long edges: a lane for an arrow that skips layers

- **Status:** Built (2026-12-13; approved 2026-12-12)
- **Depends on:**
  - automatic layout (`docs/specs/auto-layout.md`, built): the Layers mode, its layers by longest
    path, its four passes of barycentres, its links' sides and Elbow route; this step changes only
    the Layers mode;
  - arrow shaping (`docs/specs/arrow-shaping.md`, built): an arrow's stored bends, the joins from
    each end to its nearest bend routed as an automatic route is;
  - routing around bricks (`docs/specs/routing-around-bricks.md`, built): it cannot save these
    arrows alone, see Objective.
- **Found by:** the MCP trial with Claude (`docs/specs/mcp.md`, As built): its `layers` diagram had
  two arrows through three boxes, and `draw_diagram`'s description now warns agents off `layers`
  for such graphs.
- **Design:** the Design canvas "Layers: room for long edges"
  (https://claude.ai/artifact/W5euinePuXMWNFpjPx51iF), drawn from a prototype of this rule: the
  trial's graph, the gallery's checkout flow, a loop, the graph going right, and the straightened
  lanes that are not proposed.

## Objective

In a Layers frame, an arrow from a box to a box two or more layers further (or back) has nowhere
to go: the layout packs each layer's boxes a gap apart, and the Elbow route goes straight through
the boxes of the layers between. Routing around bricks cannot fix it: between two layers there
are 24 to 48 units (one and a half gaps), and between two boxes one gap, under the 32 units its
16-unit clearance needs, so it falls back to the route through the boxes. In the trial, App 1 and
App 2 → Database ran through Cache, Job queue and Workers.

This step gives such an arrow a **lane**: the layout keeps room for it in each layer it skips, as
it keeps room for a box, and draws it through that room. It is the usual answer (Sugiyama's
virtual nodes), and it makes a promise the layout cannot make today: **no arrow of a Layers frame
crosses one of its boxes.**

## Use cases

1. **An agent draws a system** (the trial's graph): Browser, DNS, CDN, a load balancer, two apps,
   a cache, a job queue, workers and a database. Database lands under Workers; the arrows from the
   apps reach it down two lanes beside Cache, Job queue and Workers.
2. **A person draws a flowchart** where a decision's "yes" jumps ahead past the steps of its "no":
   the "yes" arrow runs down a lane beside them.
3. **A loop goes back**: the gallery's "retry" from "Show the payment error" up to "Enter payment
   details" goes around the "Payment accepted?" diamond instead of through it.
4. **A person adds a step** in the middle of a chain that another arrow skips: the lane grows by a
   layer, the arrow follows.

## Key functionality

1. **Virtual nodes.** After the layers are counted (as today: longest path, the links closing a
   loop reversed for the count), each link whose two ends are two or more layers apart gets one
   virtual node in each layer between them, in either direction (a link going back up included).
   A virtual node has no thickness along the direction and no width across it: in its layer's row
   it takes a gap's room on each side, so the line is one gap from the boxes beside it and two
   lanes side by side are one gap apart. Links between two neighbouring layers are as today.
2. **Ordered with the boxes.** The crossing reduction (four passes of barycentres) runs over the
   boxes and the virtual nodes together, each long link now a chain of one-layer steps through its
   virtual nodes, so a lane takes the side that crosses fewest arrows. Ties keep the order they had
   (boxes in reading order, then virtual nodes in the links' order).
3. **Placed as today.** Each layer is laid along the siblings' axis, a gap between its members
   (virtual nodes counted), and centred on the widest. So a lane may shift sideways from one layer
   to the next: it then jogs in the gap between them (open question 1). The frame fits the lanes
   as it fits the boxes.
4. **The route through the lane.** The layout sets the link's **bends** (arrow shaping's stored
   points): from its start, straight to the middle of the gap after its layer; across to its lane;
   along the lane, jogging in the middle of a gap where the lane shifts; across, in the gap before
   its end's layer, to above its end; and straight into it. Points in line are merged, so a
   straight lane has four bends. The sides stay as today (the bottom of the one, the top of the
   other going down; the top and the bottom going back up) and the route Elbow.
5. **The layout owns them.** As it sets every link's sides and route at each change today (and
   clears their bends), it sets a long link's bends and clears a short one's. A long link that
   would need more than 16 bends (the arrows' limit, at least eight skipped layers each shifted) is
   left with none, as today.
6. **The front and the server alike.** `arrangeGraph` / `arrange_graph` return the bends with the
   sides; the page (`layouts.ts`) and the agents' layouts (`agents/layout.rs`) write them, so a
   diagram drawn by an agent is the one the page arranges again, bend for bend.
7. **Existing boards** change at their next layout: a Layers frame is arranged again when it, a
   child or a link between children is changed. Nothing is migrated.
8. **The gallery's checkout flow** gets its "retry" lane (Use case 3; the frame keeps its size).
   Its "Signed in?" branches, reshaped in auto-layout's As built to avoid a skipped layer, stay as
   they are.
9. **The agents' warning goes:** `draw_diagram`'s description no longer tells agents to avoid
   `layers` for a graph with an edge that skips a layer.

## Technical requirements and design

### Contracts (`board.graph.ts`, `graph.rs`)

- `GraphPlaced` gains `bends: number[][]` (Rust: `Vec<Vec<f64>>`), one list per link in the
  links' order, x then y, in board units, rounded to 1/32 like the boxes; empty for every link in
  Tree and Radial and for a short link in Layers.
- `placeLayers` builds the virtual nodes after the layers are counted, from the links in their
  given order, runs the barycentre passes on the expanded chains, places the rows, then builds each
  long link's points from its chain and the layers' starts and sizes (`levelStarts`). Every step in
  the same order and with the same sums in both languages, as today.
- **Fixtures** (`graph-layouts.json`): the trial's graph going down and going right, a link going
  back up two layers, two long links side by side, and a lane that shifts. The existing cases keep
  their results (none has a long link), but each gains its `bends`.

### Front (`layouts.ts`)

- A link's update compares and writes `bends` from `placed.bends` instead of clearing them; the
  test that leaves a link unchanged compares its bends too (within 1/32).

### Server

- `agents/layout.rs` writes the bends as the front does; `diagrams.rs` draws the gallery's graphs
  with them; the test that the front moves nothing in the gallery covers the bends.
- `agents/mcp.rs`: the warning removed from `draw_diagram`'s description; `docs/specs/mcp.md`'s As
  built notes it.

### Data

- None: the arrows' bends exist (snapshot version 5, changes, clipboard). No migration.

### Performance

- At most one virtual node per skipped layer per link: a Layers graph of 500 with long links stays
  under the 10 ms of auto-layout's Performance. No bench scenario lays out Layers; the auto-layout
  scenario (`-g auto-layout`) is a Tree and is run to check nothing moved.

## Tests and benchmark

- **Unit (contracts, both languages):** the fixtures above, matched bit for bit; a property-style
  test over the fixtures that no link's route (anchors, bends, straight joins) crosses a box of the
  graph other than its ends.
- **Unit (web):** a Layers batch writes a long link's bends and clears a short link's; arranging
  again changes nothing.
- **Integration (server):** `draw_diagram` with the trial's graph: the arrows' stored bends, and
  no arrow crossing a box; the gallery arranged by the front moves nothing.
- **E2E** (`board-graph.spec.ts`): Shift+Y on boxes with a long link: the arrow saved with its
  bends, undo.
- **In the app:** the trial's graph drawn through the MCP and by hand, going down and right.
- **Bench:** `pnpm bench:quick -- -g auto-layout`, with the user's go-ahead.

## Acceptance criteria

1. In a Layers frame, an arrow between boxes two or more layers apart goes through a lane between
   the boxes of the layers it skips, and crosses no box, going down or right, forward or back.
2. The trial's graph, drawn by `draw_diagram` with `layers`, has no arrow crossing a box, in the
   page as on the server, and the page arranging it again moves nothing.
3. The gallery's "retry" arrow goes around the diamond.
4. Short links, Tree and Radial are unchanged.
5. `draw_diagram`'s warning is gone.
6. `pnpm check:full` passes; the bench's auto-layout scenario holds its baseline.

## Out of scope

- Straight lanes and balanced places (a full coordinate assignment, Brandes–Köpf): lanes may jog.
- Ports: several arrows entering a box at the middle of the same side (as today).
- Links within a layer, and a Tree's links that are not its parent's: unchanged.
- Labels on long links: placed by the label placement's own rule along the new route.

## Open questions

1. **Jogs rather than straight lanes.** Each layer stays centred as today, so a lane may shift
   between two layers: a jog in the gap (two more bends, never over a box). Pushing the boxes aside
   to keep every lane straight was tried in the prototype: on the trial's graph it pushed both
   lanes and the boxes to one side (canvas, artboard 5). Proposed: jogs.
2. **The layout writes bends.** A long link then looks shaped by hand to the inspector (its
   "automatic route" command shows), and a reset is undone at once by the layout, which owns the
   frame's arrows as it owns their sides today. The other way, a lane drawn by the router alone,
   would need wider gaps everywhere (see Objective) and would depend on the routing area and its
   budget. Proposed: bends.
3. **A lane's width:** a virtual node with no width, so the line runs one gap from the boxes (16
   to 64 units) and two lanes are one gap apart. Proposed as is.

## Validation

Approved by the user on 2026-12-12 ("Approve as proposed"), with the three open questions'
choices as proposed.

## As built

- **Contracts:** `placeLayers` / `place_layers` build the virtual nodes and return each long
  link's way; `GraphPlaced.bends` carries it, rounded to 1/32. The barycentre now reads the
  one-layer steps (virtual nodes included) instead of the links between neighbouring layers, so
  graphs without a long link are placed as before. A link of a Tree or a Radial, a short link and a
  link needing more than 16 bends get none.
- **Fixtures:** three cases added to `graph-layouts.json` (the trial's graph going down and going
  right, a loop back up two layers); the existing "layers going right, a link back" case gained a
  lane for its link back over two layers. Both suites match them bit for bit, bends included.
- **Tests:** contracts (`board.graph.spec.ts`, `graph.rs`): the trial's graph both ways, each lane
  at least 12 units (half of a gap and a half) from every other box, its pieces along an axis; a
  loop back up; no bends in a Tree, a Radial or for a short link. Web
  (`test/board/graph-layouts.spec.ts`): a long link's bends written, a short one's cleared, and
  nothing changed when arranged again. Server: `draw_diagram` with the trial's graph (`tests/mcp.rs`),
  its two lanes clear of every box; the gallery's graphs arranged again with the same bends
  (`diagrams.rs`). No e2e was added: the page's batch and the server's write are covered by the
  unit and integration tests, and the gallery is checked by the server's test.
- **A bug found on the way, fixed:** the server read an arrow's place back as a float32's shortest
  decimal whenever a float32 held it (`read_place`), as the NestJS API did on the board. In a page's
  region, past 2^30, that is not the place: 1 074 004 480 read as 1 074 004 500, and the trial's
  lanes, drawn by the server, reached the page 20 units off (the jog 4 units from Workers). A place
  past `INSIDE_ORIGIN` is now read whole, as `stored_place` keeps it (`tests/arrows.rs`).
- **In the app:** the trial's graph drawn through the MCP on a page: no arrow over a box, two lanes
  beside Cache, Job queue and Workers; the page arranging it again (a box nudged) changes no brick
  and no bend; set to go right by the page, the lanes run above and below. The gallery's checkout
  flow: the retry arrow goes around the diamond on the right.
- **Bench:** `pnpm bench:quick -- -g auto-layout` (a Tree, the only graph scenario): Ctrl+Down on
  a leaf of a Tree of 300 on 1 000 000 bricks, median 11 ms against a baseline of 18 ms. Passed;
  the baseline is left as it is, since a Tree's placing did not change.
