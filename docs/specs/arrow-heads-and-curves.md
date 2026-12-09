# Arrow heads and curves: thirteen heads, straight and curved arrows

- **Status:** Built (2026-12-09; approved the same day, as proposed: "j'approuve tu peux
  implementer"); see "As built"
- **Depends on:**
  - the arrows (`docs/specs/arrows.md`, done): the object, its snapshot, its mesh, its two heads
    (none or a filled triangle), the A and L tools;
  - the arrows shaped by hand (`docs/specs/arrow-shaping.md`, done): the bends, their pills and
    their drag, "Auto route";
  - the text on an arrow (`docs/specs/arrow-text.md`, done): the label placed along the route's
    length and the line cut around it;
  - diamond and colours (`docs/specs/diamond-and-colours.md`, done): the anchors on an ellipse and
    a diamond, the arrow's colour in its style byte, the inspector's Colour section.
- **Place in the plan:** the fifth of the diagram features in the order validated on 2026-12-09
  (diamond and colours; free text; frames; quick connect; **heads and curves**; routing around
  bricks; rich text; icons), started early, beside frames.
- **Design:** the render proposal, the Design canvas "Arrow heads and curves"
  (https://claude.ai/artifact/5Zd74K5XguKAZAsznUFF8k): the heads, the three routes, a data model
  and a flow drawn with them, the inspector's rows and the head picker.

## Objective

Today every arrow is an elbow, and its ends are a filled triangle or nothing. That draws a
flowchart, but not the diagrams people make next:

- a **data model** reads its cardinalities from **crow's feet** ("one", "zero or many"), not from a
  label "1..n" on every link;
- a **class diagram** needs the hollow triangle (inheritance), the diamonds (composition,
  aggregation) and the open arrow (dependency);
- a **mind map**, a **state machine** or a **sketch** reads better with **curved** links, and a
  link across a free area with a **straight** one.

This step adds **thirteen heads** for each end and **two routes** beside the elbow: **straight**
and **curved**, the curve shaped by hand as the elbow is. It stays fluid at 1 000 000 bricks and
100 000 arrows: one byte more an arrow in the snapshot, no float more an instance on the GPU, the
same single draw call.

## Use cases

1. **A person draws a data model:** they link Customer to Order, then choose "One" at the start
   and "Zero or many" at the end in the inspector; the link reads "a customer places zero or many
   orders" without a label.
2. **A person draws a class diagram:** "Dog" to "Animal" with a hollow triangle at the end;
   "Car" to "Wheel" with a filled diamond at the start.
3. **A person draws a mind map:** they select its links and choose Curved; each link leaves its
   brick's side and bends smoothly into the other's.
4. **A person shapes a curve:** they drag the pill in the middle of a curved arrow; the curve
   passes through the pointer; dropped, the point stays, and the curve still follows its bricks.
5. **A person links two bricks far apart diagonally** with a straight line, no bend.
6. **A person goes back:** they choose Elbow again, or undo; every change of a head or a route is
   one step of the history, copied with the arrow, saved and seen on a second page.

## Key functionality

1. **The heads.** Each end of an arrow has a **head**, one of fourteen (0 is none), in three
   groups, drawn in the arrow's colour (or the selection's blue), sized from the line's width
   (thin or thick) and sharp at every zoom (design, artboard 1):

   | #   | Name         | Look                                              | Group      |
   | --- | ------------ | ------------------------------------------------- | ---------- |
   | 0   | None         | the line ends at the anchor                       | —          |
   | 1   | Arrow        | a filled triangle (today's head)                  | Arrows     |
   | 2   | Open arrow   | two strokes, a "V"                                | Arrows     |
   | 3   | Triangle     | a hollow triangle (UML inheritance)               | Arrows     |
   | 4   | Diamond      | a filled diamond (UML composition)                | Shapes     |
   | 5   | Open diamond | a hollow diamond (UML aggregation)                | Shapes     |
   | 6   | Dot          | a filled circle                                   | Shapes     |
   | 7   | Circle       | a hollow circle                                   | Shapes     |
   | 8   | Bar          | a stroke across the line                          | Shapes     |
   | 9   | Many         | a crow's foot: three strokes fanning to the brick | Data model |
   | 10  | One          | two bars across the line ("one and only one")     | Data model |
   | 11  | Zero or one  | a circle, then a bar                              | Data model |
   | 12  | One or many  | a bar, then a crow's foot                         | Data model |
   | 13  | Zero or many | a circle, then a crow's foot                      | Data model |
   - **Strokes** (the open arrow, the hollow shapes, the bars, the crow's feet) have the line's
     width; **hollow** shapes are empty inside: what is under them shows through, and the line
     stops at their back, never drawn inside them.
   - **The line's end:** under a filled or hollow head (1, 3–7), the line stops at the head's back;
     with a stroke head (2, 8–13), it runs to the anchor, the crow's foot's prongs meeting it.
   - **The sizes,** in board units for a thin line, × 1.25 for a thick one: Arrow 12 long and 11
     wide (today's); Open arrow 11 × 12; Triangle 15 × 14; Diamond and Open diamond 20 × 12; Dot
     and Circle 10 across, touching the anchor; Bar 14 long, 6 from the anchor; the crow's foot 14
     long and 18 wide at the anchor; One's two bars 8 and 14 from the anchor; Zero or one's bar at
     8 and circle (10 across) centred at 20; One or many's bar at 18; Zero or many's circle centred
     at 24. The canvas draws them at 100 % and 250 %.
   - **Direction:** a head points along the route at its end: the last segment of an elbow or a
     straight line, the curve's tangent at its end.
   - **Labels** keep clear of every head as they do of today's (its length along the route).

2. **The routes.** An arrow has a **route**: **Elbow** (0, today's, the default), **Straight** (1)
   or **Curved** (2) (design, artboard 2).
   - **Straight:** one straight line from the start's anchor to the end's (an anchor on a side, an
     ellipse or a diamond as today, snapped to the side's middle as today), or a free end. No
     stub out of the side, no bend, no pill: a straight arrow is never shaped.
   - **Curved:** one smooth curve from the start to the end. An anchored end leaves its side
     perpendicular to it (as the elbow's stub does); a free end leaves towards the other end. The
     curve is a cubic Bézier whose handles are along those directions, each as long as 0.4 × the
     distance between the ends, kept between 24 and 400 units. Two bricks side by side give a
     gentle S; a brick's two sides give a loop.
   - **A curve shaped by hand:** a curve may pass through **points** set by hand (its bends, stored
     as an elbow's are, at most 16): through each, smooth (Catmull–Rom tangents), its ends leaving
     as above. When a brick at one end moves, the points stay (as an elbow's bends do), only the
     ends' pieces change; moving both ends' bricks (or the arrow with the selection) moves them.
3. **Shaping a curve** (design, artboard 2, the selected states). A selected curved arrow shows:
   - a **pill at the middle of each of its pieces** (between two of its ends and points): dragging
     it adds a point there, and the curve passes through the pointer, drawn live as it will be
     (arrows.md, functionality 5);
   - a **small disc on each point**: dragging it moves the point; dropped within 6 CSS px of the
     straight line between its neighbours, the point is removed (the curve smooths out), as an
     elbow's bends merge at the drop;
   - the ends' discs, as today; dragging an end to another brick keeps the points, dragging it into
     the void keeps them too ("Auto route" forgets them, as for an elbow).
4. **Changing the route.** The inspector's Route row turns the selected arrows Elbow, Straight or
   Curved. A change of route forgets the arrow's bends or points (an elbow's bends mean nothing to
   a curve), keeps its ends, heads, label and its place along the route: one step of the history.
5. **The tools.** A and L draw with the **route last chosen** in the inspector on this page (Elbow
   until then), A with an Arrow at its end, L with none, as today. The tool bar's icons stay. (Open
   question 3.)
6. **The inspector** (design, artboard 4). An arrow's card:
   - the head names it by its route: "Elbow arrow", "Straight arrow", "Curved line"…;
   - **Stroke** gains a **Route** row, three icon buttons: Elbow, Straight, Curved;
   - **Ends**: Start and End, each **a picker**: a button showing the head (drawn pointing outward)
     and its name, opening a grid of the fourteen in their three groups; arrows keys move in the
     grid, Enter or a click chooses, Escape closes. A **swap** button (⇄) between the two rows
     exchanges the start's head and the end's. Several arrows with different heads show "Mixed".
   - "Auto route" shows on a shaped elbow and on a curve with points.
7. **Everything else, unchanged.** Heads and route are fields of the arrow: copy and paste,
   duplicate, undo and redo, the other pages and the saving carry them; the hit test, the rectangle
   selection, the label's place and its cut follow the route, straight or curved.
8. **The gallery** (`crates/applied-server/src/diagrams.rs`), in the functions whose "Later"
   comments name heads or curves: the order's lifecycle's transitions curved (the main row
   straight, the ways out and the "payment failed" loop curved); the mind map's branches and leaves
   curved; the data model's links take crow's feet, their labels the verb only; the legend gains a
   "Heads" row and a "Routes" row (open question 4).

## Technical requirements and design

### Data and API

- **Database** (migration `20261218000000_arrow_heads_curves.sql`): `arrow` and `arrow_change`
  gain `start_head` and `end_head` (`INTEGER NOT NULL DEFAULT 0 CHECK (… BETWEEN 0 AND 13)`, null
  allowed in the log as its other columns) and `route` (`INTEGER NOT NULL DEFAULT 0 CHECK (route
BETWEEN 0 AND 2)`); `start_head` and `end_head` are filled from `heads` (bit 0 → 1, bit 1 → 1),
  then `heads` is dropped. SQLite adds the columns in place.
- **Changes** (`board.change.ts`, `change.rs`, shared fixtures): `ArrowFields` loses `heads` and
  gains `startHead`, `endHead` (0–13) and `route` (0–2), optional in a create (0 by default) and an
  update; the checks refuse values outside. A batch still carrying `heads` (a page opened before
  the upgrade) is read as Arrow heads, so no edit is lost during an upgrade.
- **Snapshot, version 5** (`board.arrow.ts`, `arrow.rs`, shared fixtures; `ARROWS_VERSION` 5):
  the flags' bits 6–7, today's heads, become the **route**; a new column **`heads`** (uint8: the
  start's head in bits 0–3, the end's in bits 4–7) follows the styles. An arrow takes 48 bytes (47
  today): 100 000 arrows, 100 kB more before gzip. Versions 1 to 4 are still read: their head bits
  as Arrow heads, their route Elbow.
- **Clipboard document,** version 4: the arrow's `startHead`, `endHead` and `route`; versions 2 and
  3 still read (their `heads` as Arrows).
- **Seed** (`seed.rs`): a tenth of the arrows curved and a tenth straight, and a fifth with heads
  drawn among the fourteen, derived from existing draws so a seed gives the same board as before
  but for them. The bench measures them.

### Front

- **Routing** (`arrow-route.ts`), kept in separate, named functions so that the next step (routing
  around bricks) changes the elbow's without touching them:
  - `routeStraight(start, end, out)`: the two points.
  - `routeCurve(start, end, points, count, out)`: the curve's cubic pieces written as their
    control points (1 + 3 × pieces points), from the ends' directions and the points; no
    allocation.
  - `curvePoint`, `curveTangent`, `flattenCurve(out, tolerance)`: for the hit test, the rectangle
    selection, the label's place by length and the pills; written into kept arrays.
  - `routeArrow` dispatches on the route; the elbow's code is unchanged.
- **The store** (`arrows.ts`): the heads' byte and the route in the slot's style bytes (the heads
  byte holds both ends' kinds); `emit` writes, per route:
  - an elbow: as today;
  - a straight line: one piece;
  - a curve: each cubic piece as **two to four quadratic pieces** (by its length on the board,
    so the error stays under a hundredth of the line's width), a new instance kind
    (`KIND_QUAD`): its ends in `aEnds`, its control point and the dash's phase in `aMore`; the
    line cut around a label by splitting a quadratic at the box's edges (de Casteljau);
  - each head: one instance (`KIND_HEAD`), its kind in the instance's free float (`aKind`'s `z`
    and `w` keep its half width and length), its tip and direction as today. A compound head (a
    circle and a crow's foot) is still one instance.
  - The line is drawn short of a head that needs it (its "back", per kind); on a curve, by
    cutting its last quadratic piece at that distance from the tip.
  - The instance stays 14 floats; an arrow's most instances grow by the quadratic pieces of a
    curve shaped by hand (17 pieces × 4 at most).
- **The shader** (`board-arrows.ts`): the quadratic piece's exact distance (the closed form, a
  cubic's roots), its dash along its length (by its parameter, scaled to the piece's length); the
  heads' distances by kind: the triangle (today), strokes for the open arrow, bars and prongs, the
  hollow shapes as rings of the line's width, the circle and the diamond. One branch per instance,
  uniform within it.
- **Selection** (`selection.ts`, `selection-overlay.ts`): the curve's pills and points' discs, and
  two gestures, `curve-piece` (adds a point) and `curve-point` (moves it, removes it at the drop);
  hit test and rectangle selection on the flattened curve.
- **Inspector** (`inspector-state.ts`, `inspector-edits.ts`, `ui/inspector.tsx`): the Route row,
  the two head pickers and the swap; the heads' icons drawn by one small SVG component from the
  same sizes as the shader's.
- **Tools** (`arrow-creation.ts`): the route last chosen, held by the page's editor.

### Performance

- One byte more an arrow in the snapshot; no float more an instance; no per-frame allocation; one
  draw call. A curve is routed when its ends or points change, as an elbow is.
- A curved arrow writes 2 to 4 quadratic pieces where an elbow writes 3 to 9 pieces and corners:
  the instances do not grow with the curves.
- The bench at 1 000 000 bricks and 100 000 arrows (a tenth curved, a tenth straight, a fifth
  with other heads) holds the spec's thresholds and the baseline (run by the coordinating session
  on `main`).

## Tests and benchmark

- **Unit (contracts, both languages, shared fixtures):** the snapshot v5's heads byte and route
  bits; versions 1 to 4 read as Arrow heads and Elbow; the changes' new fields and their checks;
  a batch with `heads` read as before.
- **Unit (web):** `routeStraight` and `routeCurve` from every pair of sides, free ends, an
  ellipse and a diamond, through points; the curve's tangent at its ends perpendicular to the
  sides; `flattenCurve` within its tolerance; the quadratic pieces' error; the label placed on a
  curve and the cut; the hit test on a curve; the line short of each head kind; the curve's pills
  and points dragged, a point removed at the drop; the inspector's Route row, pickers and swap;
  the clipboard v4 and v3.
- **Server:** the migration on a board with heads (bits turned into kinds); arrows created and
  updated with heads and routes, baked into a v5 snapshot, logged; values out of range refused.
- **E2E (`board-arrow-heads.spec.ts`):** an arrow turned Curved from the inspector, kept after a
  reload and seen on a second page; its pill dragged, the curve through the point; a brick moved,
  the point kept; Straight; a crow's foot and a hollow triangle chosen in the pickers, read in the
  pixels (the triangle's inside the board's colour, the crow's prongs present); swap; undo of each.
- **Bench:** the existing arrows' scenarios on the board seeded again (run by the coordinating
  session).

## Acceptance criteria

1. **Given** an arrow selected, **when** a head is chosen in the Start or End picker, **then**
   that end draws it, sharp at 25 %, 100 % and 400 %, in the arrow's colour; hollow heads show the
   board through them and no line inside. — _unit, e2e_
2. **Given** an arrow, **when** Straight is chosen, **then** it is one straight line between its
   anchors; **when** Curved, **then** a smooth curve leaving each anchored side perpendicular. —
   _unit, e2e_
3. **Given** a curved arrow selected, **when** its middle pill is dragged, **then** the curve
   passes through the pointer at every frame and keeps the point after the drop and a reload;
   **when** a brick at one end moves, **then** the point stays. — _unit, e2e_
4. **Given** a point dragged back near the line between its neighbours, **then** it is removed at
   the drop. — _unit_
5. **Given** a label on a curved or straight arrow, **then** it sits on the route at its place,
   the line cut around it. — _unit, e2e_
6. **Given** any change of a head or a route, **then** undo and redo restore it, copy and paste
   carry it, and a second page shows it within 3 s. — _e2e_
7. **Given** a board baked before, **then** its arrows are drawn as before (Elbow, Arrow heads). —
   _unit, server_
8. **Given** the gallery, **then** its lifecycle and mind map show curves. — _look_
9. **Given** 1 000 000 bricks and 100 000 arrows, a tenth curved, **then** the bench holds its
   thresholds and baseline. — _benchmark, run on `main` by the coordinating session_

## Out of scope

- Routing around other bricks (the next arrow step), and the elbow's routing itself, unchanged.
- Straight arrows shaped by hand (a polyline of several straight pieces): a straight arrow has no
  points; see open question 2.
- Heads sized apart from the line, heads of a colour other than the line's, a head in the middle
  of a line, other notations (Chen's, Bachman's, UML's multiplicities as text: the label does it).
- Curves in the baked preview (arrows are not in it).
- New tools or keys for straight and curved arrows (open question 3).

## Open questions

All decided on 2026-12-09, as proposed:

1. **The heads:** the fourteen above, in three groups, and their sizes as drawn in the canvas?
2. **A straight arrow shaped by hand:** none (proposed; Curved is for shaping) or a polyline whose
   corners are dragged like a curve's points?
3. **Drawing straight and curved arrows:** the A and L tools draw the route last chosen in the
   inspector on this page (proposed), or always an elbow (change it after), or new tool-bar
   buttons?
4. **The gallery's data model and legend:** their functions carry no "Later" comment naming heads,
   and the frames session may change the legend. Proposed: the data model's links take crow's feet
   (its labels keep the verb only: "places", "holds"), and the legend gains a "Heads" row and a
   "Routes" row; the coordinating session merges both branches. Or leave both as they are?

## Validation

- Design canvas: https://claude.ai/artifact/5Zd74K5XguKAZAsznUFF8k (claude.ai artifact
  `24f29afd-4696-4345-876c-80bfce1983f9`): five artboards, the heads, the routes and a curve
  shaped by hand, a data model and a class diagram, a flow and a mind map, the inspector and its
  picker.
- Approved by the user on 2026-12-09, with the canvas, every open question as proposed: the
  fourteen heads and their sizes; no straight arrow shaped by hand; A and L draw the route last
  chosen; the gallery's data model takes crow's feet and the legend a Heads and a Routes row.

## As built

Differences from the design above:

- **Quadratic pieces:** a cubic piece is drawn as 2 to 8 quadratic pieces, not 2 to 4. The count
  is set by the error, not by the length: k = clamp(ceil(cbrt(stray / 0.025)), 2, 8), where
  stray bounds the distance between the cubic and k quadratics (√3/36 · |P3 − 3P2 + 3P1 − P0| ·
  span³). With 4 at most, a tight curve (the lifecycle's "payment failed" loop) strayed 0.36 units
  from the cubic, a visible kink at 400 %. Ordinary curves still take 2 to 4; the store's test
  holds every curve under 0.05 units of a densely sampled cubic.
- **Copy and paste of heads and routes** are covered by unit tests (`clipboard.spec.ts`, the
  clipboard document's version 4, versions 1 to 3 still read), not by an e2e test. Undo, redo and
  the second page are covered by e2e (`board-arrow-heads.spec.ts`).
- **The curve's pills** are the elbow's pills, axis-aligned, at the middle of each cubic piece
  (not turned along the curve). The points are discs. A curve between two free ends, or with no
  points, is a single cubic with one pill.
- **Compound heads** (one or many, zero or many, zero or one): the line stops at the head's back
  as for every head, and the stroke between the head's marks is drawn by the head's shader, so
  the line and the head do not overlap where the head is hollow.
- **`headLength` and `headHalf`** (the old filled triangle's sizes) are removed: the heads'
  sizes are `HEAD_BACK`, `HEAD_REACH` and `HEAD_ACROSS` in `arrow-heads.ts`.
- **The head picker** opens in the inspector's flow, under its button and as wide as the card,
  rather than over the card, so it is never cut by the card's edge.
- **The shader** names the head's half width `wide`: `half` is reserved in GLSL ES and failed the
  shader's compilation in Chromium.
- **Bench (criterion 9):** not run in this branch, as agreed; it is for the coordinating session
  on `main`.
