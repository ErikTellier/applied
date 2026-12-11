# Free anchors: lines that hang from bricks, arrows that end on arrows

- **Status:** Built
- **Depends on:**
  - arrows, their heads, curves and routing (`docs/specs/arrows.md`,
    `docs/specs/arrow-heads-and-curves.md`, `docs/specs/routing-around-bricks.md`, done): an
    arrow's end is anchored to a brick's side at a fraction, or free;
  - quick connect (`docs/specs/quick-connect.md`, done);
  - undo, copy and paste, the inspector (done).
- **Place in the plan:** the second of the five diagram mechanisms validated on 2026-12-11
  (container layout; **free anchors**; automatic layout; shape settings; rich text), chosen after
  their POCs: https://claude.ai/artifact/H8qiTnJL9sEHYCSnjW9Agk, artboard "2 · Ancrages libres".
- **Design:** the POC's artboard is the render proposal: dashed lifelines under three
  participants, messages dragged up and down them, a note's link ending on the middle of a message.

## Objective

A sequence diagram, a timeline, a BPMN flow with junctions, a bus with taps, a note pointing at an
arrow: each needs an arrow whose end is not on a brick's side but somewhere along another line.
Today an end is anchored to a brick or free, so a lifeline drawn under a participant stays behind
when the participant moves, and a message drawn between two lifelines is two free ends that nothing
holds.

This step lets an arrow's end sit **on another arrow** (a line is an arrow without heads), at a
fraction of its length, and lets a line's free end be **carried** by its anchored end, so a line
hangs under a brick and follows it. Two small changes to the arrow's end, no new block: a lifeline
is a line, a message is an arrow between two lines, a timeline's ticks are lines on a line.

## Use cases

1. **A person draws a sequence diagram:** three boxes, "User", "Web app", "API". From the bottom of
   each, the line tool (L) drags a dashed line down: a lifeline. They drag a participant aside;
   its lifeline follows, straight under it.
2. **A person draws a message:** with the arrow tool, they press on the "User" lifeline and release
   on the "Web app" lifeline. Both ends snap onto the lines, a dot marking where. They type "Click
   Pay" on the arrow.
3. **A person reorders messages:** they drag the message "201 Created" by its middle, up or down.
   It slides along both lifelines, staying horizontal, and its label follows.
4. **A person annotates an arrow:** a note's link ends on the middle of "POST /orders". When that
   message moves, the link follows.
5. **A person draws a timeline:** a long horizontal line, then short lines starting on it, each with
   a date. Moving the timeline moves the ticks.
6. **A person draws a bus:** a thick line, and arrows from five servers ending on it at different
   places.

## Key functionality

1. **An end on an arrow.** An arrow's end can be anchored to another arrow (its **host**) at a
   fraction `at` (0 to 1) of the host's drawn length. The end is drawn at that point of the host's
   route, wherever the host goes, and meets the host square (an elbow arrow leaves at a right angle
   to the host's segment there).
2. **Snapping onto an arrow.** While the arrow or line tool drags an end, or an end is dragged, an
   arrow whose route passes within reach of the pointer (`END_REACH_PX`) offers its nearest point.
   A dot marks it, and the host is drawn in the accent colour. A brick's side under the pointer
   takes precedence over an arrow, so drawing between two bricks works as today. Alt held while
   dragging keeps the end free.
3. **A carried end.** A free end can be **carried** by the arrow's other end when that end is
   anchored: it keeps its offset from the anchored end. A line drawn from a brick's side with the L
   tool has its free end carried; the inspector offers "Follows its brick" for any arrow with one
   anchored end and one free end. A carried end dragged by hand keeps being carried, at its new
   offset.
4. **Moving an arrow along its hosts.** An arrow whose two ends are on arrows, dragged by its
   middle, slides along its hosts: each end takes the point of its host nearest the pointer's line
   across the arrow, so a message between two parallel lifelines stays horizontal. An arrow with one
   end on a host and the other free or on a brick slides its hosted end the same way.
5. **Chains.** A host can itself be hosted (a note on a message on a lifeline). An arrow is routed
   after its hosts. A chain is at most 4 arrows deep, and a loop (an arrow hosted, through others,
   by itself) is refused when the end is dropped: the end stays free.
6. **When a host goes.** A host deleted frees the ends on it where they were drawn, in the same
   change and undo step, as a deleted brick does to its arrows. Undo puts them back on it.
7. **Copy and paste.** An arrow copied with its host keeps its end on the copy. Copied without it,
   its end is pasted free.
8. **The gallery.** A sequence diagram joins it ("Checkout"): three participants, their lifelines,
   five messages (one to itself, two replies dashed), and a note anchored on a message.

## Technical requirements and design

### Data and API

- **An end's host:** `ArrowEnd` gains `arrow: id | null`, the host arrow. With a host, `brick` is
  null, `side` is 0 and `at` is the fraction along the host. `x`, `y` stay the end's last saved
  place, used when the host is gone, as for a brick.
- **A carried end:** `ArrowEnd` gains `carried: boolean`. With `carried`, the end is free and `x`,
  `y` are its offset from the other end's place, not its place. Only one end may be carried, and the
  other end must be anchored (to a brick or a host).
- **Storage:** `arrow` and `arrow_change` gain `start_arrow`, `end_arrow` (INTEGER, 0 for none) and
  `start_carried`, `end_carried` (0/1), migration `20261229000000_free_anchors.sql`. The rule:
  an end has a brick or a host or neither, never both; a carried end has neither, and its other end
  has one.
- **The arrows' snapshot** (`ARW1`, version 9): two uint32 columns for the hosts, and the carried
  ends as two more flag bits next to the sides. Version 8 reads with no host and nothing carried.
- **Changes:** the end's `arrow` and `carried` in an arrow's create and update; a batch may name a
  host by its ref. Checks in `board.change.ts` / `change.rs` (`parseEnd`, `parse_end`), and the
  server refuses a host that does not exist or a loop.
- **Fixtures:** `arrows.json` and `changes.json` gain hosted and carried ends.

### Front

- **`arrows.ts`:** the store keeps hosts like bricks: `anchorsById` also maps a host arrow to the
  arrows on it, so `touch` of an arrow marks its guests stale. `update()` routes stale arrows
  hosts first (a topological order over at most 4 levels). `placeEnd` gains the hosted case,
  `routePoint(host, at)`, and the carried case, the other end's place plus the offset.
- **`arrow-route.ts`:** `hostedEnd(point, direction)` gives a `RouteEnd` that leaves square to the
  host's segment.
- **`arrow-creation.ts`:** `endAt` also searches the arrows near the pointer (`ArrowStore.arrowAt`
  within reach, then the nearest point on its route and its fraction), after the bricks.
- **`selection.ts`:** dragging an arrow whose ends are hosted slides them (item 4) rather than
  freeing them. The overlay draws the dot on the host and the host in the accent colour.
- **`board-editor.ts` `expand`:** a deleted arrow frees its guests' ends, as a deleted brick does.
- **Inspector:** "Follows its brick" for an arrow with one end anchored and one free.

### Performance

- Nothing per frame drawn. A hosted arrow is rerouted when its host is, within the routing budget
  that exists. Moving a participant with 20 messages on its lifeline reroutes 21 arrows.
- The search for a host while dragging an end asks the arrows near the pointer
  (`arrowsWithin`), as the hit test does.
- The bench gains one scenario: a participant dragged across a sequence of 10 lifelines and 200
  messages, on 1 000 000 bricks, held to the selection drag's thresholds.

## Tests and benchmark

- **Unit (contracts, both languages):** hosted and carried ends parsed, checked and refused (both
  a brick and a host; carried with no anchored end; `at` out of range); the snapshot's version 9
  and version 8 read.
- **Unit (web):** the hosted end's place and direction on straight, elbow and curved hosts; routing
  order of a chain; a loop refused; the carried end following; sliding a message; a host deleted
  freeing its guests and undo.
- **Integration (server):** hosts stored and read back; an unknown host or a loop refused; a host
  deleted.
- **E2E** (`board-anchors.spec.ts`): a lifeline drawn from a box and carried when the box moves; a
  message drawn between two lifelines, slid along them, its ends saved; a note's link on a message;
  undo of each; reload.
- **Bench:** the scenario above.

## Acceptance criteria

1. An arrow's end can be dropped on another arrow or line and stays on it, at the same fraction,
   when the host moves or is reshaped.
2. A line drawn from a brick with L follows the brick, its free end carried.
3. An arrow between two lifelines slides along them when dragged by its middle, staying horizontal.
4. A chain of hosts is routed in order; a loop is refused.
5. A host deleted frees its guests, and undo restores them.
6. Each change is one undo step, saved and read back after a reload. Boards saved before read as
   before.
7. The gallery shows a sequence diagram.
8. `pnpm check:full` passes, and the bench passes with its new scenario.

## Out of scope

- Activation bars on lifelines (narrow boxes: possible once a box can be under 40, with shape
  settings).
- An end anchored anywhere on a brick's outline (rather than on a side at a fraction).
- Junction dots drawn automatically where arrows meet (a dot is a small ellipse, with shape
  settings).
- Arrows routed around other arrows.

## Open questions

1. **A lifeline is a line with a carried end**, rather than a brick property ("draws a line under
   it"). It is a line like any other: dashed, coloured, its length set by its end, and messages
   anchored to it. The cost: it takes two gestures (the box, then the line).
2. **A carried end is set by the L tool when a line starts on a brick**, and by the inspector
   otherwise. Arrows drawn before keep their free ends where they are.
3. **A brick takes precedence over an arrow when snapping**, with Alt to stay free. The other way
   makes drawing between bricks crossed by arrows harder.
4. **Chains stop at 4 levels**, enough for a note on a message on a lifeline on a frame's line.

## Validation

Approved by the user on 2026-12-11 ("Approve all four", with the other three remaining diagram
mechanisms), with the choices of the open questions as proposed.

## As built

Differences from the design above:

- **The snapshot (version 9):** the hosts are two `u32` columns after the groups, 0 for none. The
  carried flags are bits 6 and 7 of an arrow's style byte, not flag bits. Version 8 and earlier read
  with no host and nothing carried.
- **The tables:** `start_arrow`, `end_arrow`, `start_carried` and `end_carried` are `NOT NULL
DEFAULT 0` on `arrow` and `arrow_change`, so 0 means "on no arrow". Two partial indexes on the
  hosts find an arrow's guests.
- **The server's checks** run after the batch is written, inside its transaction, so a refusal
  drops the whole batch (400). A host given by a reference must be an arrow created earlier in the
  same batch. The chain counts the hosts above, the guests below and the arrow itself, at most 4,
  so hanging a chain on a new host is refused too.
- **Item 6, a host deleted:** as with a brick deleted, the server leaves its guests' host columns
  as they are. The page frees the guests in the same batch, before the delete, at the places they
  are drawn. A carried end whose other end goes free is freed too. The undo puts the host back
  first and its guests on it.
- **Item 2, snapping:** a frame meets the end being drawn by its border, as a press meets it, not
  by its inside. Before this, an end dropped on a frame's empty ground went onto the frame. That
  would have kept every arrow drawn inside a frame, a sequence diagram's first of all, from ending
  on a lifeline. The host is searched like the hit test (`arrowAt`), each arrow's routing window
  checked first, not through `arrowsWithin`.
- **Item 3, "Follows its brick":** a row of two choices, Free and Follows. It shows when every arrow
  selected has exactly one end anchored, to a brick or an arrow.
- **Item 7, copies:** an end on an arrow copied with it goes on the copy, and the copies of the
  hosts are created first. An end on an arrow not copied is free where it was drawn. A carried end
  stays carried while its other end stays anchored.
- **The gallery:** the panel is "Checkout, in sequence": four participants, their lifelines carried
  below them, seven messages, the answers dashed.
- **Bench:** the participants stand 280 apart, 3 000 units left of the board as in the other
  scenarios; further left, the preview's atlas outgrows its 4 096 px.

Measured on 2026-12-11 (Edge, 1 000 000 bricks): a participant dragged across 10 lifelines and 200
messages, median 5.6 ms, p95 5.6 ms, 0 dropped of 1 800, every move drawn at the next frame.
The arrows' scenarios (100 000 arrows; 1 000 dragged with their arrows) and the selection drag are
unchanged or better: median 5.6 ms, p95 5.6 ms everywhere.
