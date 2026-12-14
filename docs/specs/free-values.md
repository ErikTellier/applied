# Free values: any colour, free sizes and shape settings

- **Status:** Approved (2026-12-14). Steps 1 and 2 of 3 built: any colour for a brick and an
  arrow, from the page and the agents. Step 3 built: free corners, slant, points, opacity, border
  width and text size.
- **Depends on:**
  - the brick and its colours (`docs/specs/brick.md`, `docs/specs/diamond-and-colours.md`, done):
    a fill out of 8 and a colour out of 8, as indexes;
  - shape settings (`docs/specs/shape-settings.md`, done): corners, slant, points and opacity, as
    indexes into short lists, packed in the brick's look;
  - the inspector (`docs/specs/inspector.md`, done).
- **Place in the plan:** the first of two steps asked on 2026-12-14 ("tu forces toujours les
  couleurs sur un set alors que on pourrait avoir du custom, pareil les shapes etc"): free values
  first, then the inspector redone element by element on top of them (no floating bar, no scroll
  bar, only what applies). A wider shape library is a step of its own after this one.
- **Design:** "Free colours and shapes" (the colour picker open on Fill, the settings as sliders
  with their numbers), shown in the conversation on 2026-12-14.

## Objective

Every value a brick takes is today an index into a short list: a fill out of 8, a colour out of 8,
a border out of 3 widths, a text size out of 8, corners out of 4, a slant out of 5, points out of 4
and an opacity out of 4. A person who wants their brand's blue, a 2 px border, a 20 px title or a
corner radius of 12 can't have it.

This step makes these values free: **any colour**, with its opacity, and **any number** within a
range for the border's width, the text's size, the corners, the slant, the points and the fill's
opacity. Today's values stay as presets, a click away. The board stays as fluid at 1 000 000
bricks: a brick keeps its 28 bytes on the GPU and its 20 bytes in a chunk.

## Use cases

1. **A brand colour:** a person selects three boxes, opens the fill's picker and types `#0B5FFF`.
   The three boxes turn that blue. Their next box offers that blue first, under "On this board".
2. **A see-through fill:** a person drags the fill's opacity to 30 %. The box's fill lets the boxes
   under it show; its border and text stay opaque.
3. **A finer border:** a person drags the border's width to 2. The box's border is 2 units wide.
4. **A title of its own size:** a person sets a text's size to 20. It is drawn at 20, between M (18)
   and L (24).
5. **A precise shape:** a person sets the corners to 12, then the points to 20 %. The box becomes a
   hexagon with rounded corners.
6. **A board made before:** a person opens a board made before this step. Every brick looks the
   same as before, and its values show in the inspector as the presets they were.
7. **An agent:** an agent creates a box with `"fill": "#0B5FFF"`. It is drawn in that blue. An agent
   that sends `"fill": 2` still gets Blue.

## Key functionality

1. **Any colour for a fill, and any colour for a brick's or an arrow's colour** (its border, its
   text, an arrow's line and label), each with its own opacity (0 to 100 %). The picker offers:
   - a saturation and value square, a hue slider and an opacity slider;
   - the colour's hex (`#RRGGBB` or `#RRGGBBAA`), typed or pasted;
   - **On this board:** the colours the board uses, most recent first, and + to keep the one shown;
   - **Theme:** today's 8 fills and 8 colours.
2. **The board's colours:** each board holds the custom colours its bricks and arrows use, up to
   **248**. Today's 8 fills and 8 colours stay as they are and count for none of them. When a board
   holds 248, a new colour is refused with "This board holds 248 colours: use one of them", and its
   unused colours are freed by a compaction of the board.
3. **Free numbers, with today's values as presets:**

   | Value          | Range                 | Step | Presets (today's)                   |
   | -------------- | --------------------- | ---- | ----------------------------------- |
   | Border width   | 0 to 12 units         | 0.5  | None 0, Thin 1.5, Thick 3           |
   | Text size      | 8 to 128 units        | 1    | 12, 14, 18, 24, 32, 48, 64, 96      |
   | Corners        | 0 to 63 units, + Pill | 1    | Square 0, Default 8, Large 16, Pill |
   | Slant          | −40 to 40 %           | 1    | −30, −15, 0, 15, 30                 |
   | Points         | 0 to 50 %             | 1    | 0, 15, 25, 50                       |
   | Fill's opacity | 0 to 100 %            | 1    | 100, 75, 50, 25                     |

   Each is a slider with its number beside it, typed or stepped with ↑ and ↓; the presets stay a
   click away. The fill's opacity is the fill colour's opacity (item 1): one value, shown in both.

4. **Nothing is lost:** a brick made before reads the same values it had; a value typed out of its
   range is held to it; an undo gives back the value before, whatever it was.
5. **The same values everywhere:** the canvas, the hit test, an arrow's end on an outline, the
   preview's pictures, the thumbnails and the API agree, as today.

## Technical requirements and design

### Data and API

- **The board's colours:** a table `colour (id INTEGER PRIMARY KEY CHECK (id BETWEEN 8 AND 255),
rgba INTEGER NOT NULL UNIQUE)`, its rows sent with the board's description (`colours`: id and
  `#RRGGBBAA`). Ids 0 to 7 are today's fills, or today's colours, as the field says.
- **A brick's `fill` and `color`, and an arrow's `color`,** become 0 to 255: 0 to 7 as today, 8 to
  255 one of the board's colours. The CHECKs are widened by a migration. No brick changes.
- **Changes:** `fill` and `color` take an index as today, or a hex string (`"#0B5FFF"`,
  `"#0B5FFF80"`). A hex equal to a theme's colour is stored as its index; another is found in the
  board's colours, or added to them in the same transaction, and stored as its id. The batch's
  answer gives the colours added, so the page draws them at once. The page sends hex strings for
  custom colours and lets the server number them: a board's colours are numbered in one place.
- **Free numbers:** the brick's `border` (0 to 2) becomes `borderWidth` (0 to 24, in half units);
  `textSize` (0 to 7) stays and a new `textPx` (8 to 128, 0 for none) overrides it when given; the
  look is widened to 32 bits: corners (7 bits: 0 to 63, 64 for a pill), slant (7 bits: −40 to 40),
  points (6 bits: 0 to 50), opacity (7 bits: 0 to 100) and 5 bits free. A look of 0 stays today's
  look, so a brick made before needs no rewrite: the old packed look is read by its version.
- **The chunk, version 18:** `paint` holds the fill and the colour as one byte each (two columns,
  `fill` and `color`, uint8) in place of 3 bits each; the looks' column becomes uint32; the
  border's width and the text's size in pixels go in a sparse column (index, uint8 border in half
  units, uint8 size), listing only the bricks whose values are not today's presets. A brick of
  today's values costs the same 20 bytes plus one byte for its colour; versions 3 to 17 are still
  read.

### Front

- **The shader:** the 8 fills and 8 colours become a table of 256 RGBA entries, a uniform buffer or
  a 256 × 1 texture, the board's colours written into entries 8 to 255 when they change. A brick's
  instance keeps its 28 bytes: its fill and colour bytes already hold 8 bits each, of which 3 were
  used. The look's two 16-bit halves carry the wider look. No allocation per frame, nothing sent to
  the GPU when nothing changed.
- **The picker:** a component of the inspector, its square drawn on a canvas; the board's colours
  read from the description and the batches' answers.
- **Sliders:** one component for every free number: slider, number field, presets; a drag edits the
  live brick and makes one history step on release.

### Server

- Contracts in both languages (`board.brick`, `board.change`, `board.chunk`, `board.look`), the
  shared fixtures extended with custom colours, free looks and version 18.
- The preview's and the thumbnails' painting reads the board's colours and the free values.
- The MCP's tools take and give hex colours; their descriptions say so.

### Performance

- No bigger brick on the GPU (28 bytes) and a chunk 1 byte a brick bigger (the colour's own byte),
  less after gzip.
- Bench scenarios to compare: loading, panning and zooming at 1 000 000 bricks, recolouring a
  selection of 10 000. Run only once the user asks for it.

## Acceptance criteria

1. A box filled with `#0B5FFF` at 30 % is drawn in that colour, the box under it showing through,
   after a reload and on a second page.
2. A colour typed once is offered first under "On this board" for the next brick.
3. The 249th distinct custom colour on a board is refused with its message; nothing else changes.
4. A border of 2, a text of 20, corners of 12, points of 20 % and a slant of −10 % are each drawn,
   hit and reached by an arrow as their numbers say, after a reload.
5. A board made before this step draws every brick as before, its chunks read at their versions.
6. An agent's `"fill": "#0B5FFF"` and `"fill": 2` are both drawn as asked.
7. Bench: no figure worse than its baseline beyond its tolerance.

## Out of scope

- **New shapes** (triangle, star, cylinder, cloud, document, callout, arrow, cross): the next
  shape library step, with its own spec.
- **The inspector element by element** (no floating bar, no scroll bar, only what applies): the step
  after this one. This step puts the picker and the sliders in today's inspector.
- A border colour apart from the text's colour (open question 1).
- Gradients, images as fills, a theme of the board's own.

## Open questions

1. **Border and text colours apart?** Today one colour draws a brick's border and its text. Apart,
   they need a third byte that a brick's 28 bytes on the GPU don't have room for. Proposed: keep one
   colour in this step.
2. **248 colours a board:** enough? Proposed: yes; a board that holds more is a palette, not a
   diagram.
3. **Text sizes above 96:** proposed up to 128, as the texts' atlas draws them sharp up to there.

## Validation

- Unit tests: hex parsing and printing, the look's packing and its old versions, the colour table,
  the chunk's version 18 and the reading of 3 to 17, in both languages through the fixtures.
- Server tests: the migration, a batch adding colours, the 248 limit, the compaction.
- E2E: use cases 1 to 6.
- Bench, when asked: the scenarios above against the baseline.

## As built

### Step 1: any colour for a brick (2026-12-14)

- **Ids:** a board's own colours are 8 to **254**, so a board holds **247**, not 248: 255 is kept
  for the page's preview of a colour being picked and is refused in a change and a chunk. The
  message is "This board holds 247 colours: use one of them."
- **Chunk, version 18:** the paints are a sparse column after the looks (count, indexes, then a fill
  and a colour byte each, padded to 4), as the looks are, rather than a byte a brick: a brick in
  the theme's colours costs nothing more, and a chunk with none costs 4 bytes. Such a brick's paint
  byte holds 0 in their place.
- **GPU instance:** still 28 bytes. The fill and the colour take their whole bytes; the lock moved
  from the fill byte's bit 6 to the spare byte after the look (`FLAGS_OFFSET`). Every program reads
  its colours from one 256 × 3 texture (`palette-glsl.ts`: fills, lines' colours, texts' colours),
  written again only when the board's colours change. A fill's opacity multiplies the look's; a
  colour's opacity applies to the border and the text.
- **API:** `POST /v1/board/colours` `{ "rgba": "#RRGGBB[AA]" }` numbers a colour (once) and answers
  `{ id, rgba }`; the page calls it before it paints, so its own copy holds the server's id. A
  batch may also name a brick's `fill` or `color` by its hex: the server numbers it before the
  contracts check the batch (`colours.rs`, `resolve_colours`), and refuses an id the board does not
  hold. The description lists `colours` and its tag counts them.
- **Picker:** in the inspector's panel, under the theme's swatches: the board's own colours, then +
  for a saturation square, a hue slider, an opacity slider and the hex. A colour applies when the
  pointer is released or the hex entered; there is no live preview on the canvas while dragging
  yet, and the ribbon's palettes still show the theme's colours only.
- **Preview and thumbnails** paint the board's colours, their fills opaque.
- **Not in this step:** arrows and agents (step 2); no compaction frees the unused colours; a brick
  copied to another board keeps its colour's id, which that board may not hold.

### Step 2: arrows, and agents' hex colours (2026-12-14)

- **Arrows' snapshot, version 10:** the hosts are followed by a column of the arrows' colours, one
  byte an arrow, padded to 4; the style's bits 2–4 keep the colour only when it is the theme's.
  Version 9 is read with its colour from the style. The page draws an arrow and its label in any of
  the board's colours, its opacity included; a change takes an arrow's `color` up to 254, or as a
  hex, as a brick's.
- **Agents:** `fill` and `color` take a name or any colour as `#RRGGBB` / `#RRGGBBAA`, numbered in
  the step's own transaction (`resolve_colours_in`); `read_whiteboard` gives an arrow's own colour
  by its hex, as a brick's. The tools' schemas list the names and a hex pattern.
- **The text editor** shows a brick's or a label's text in its colour, the board's own included.

### Step 3, first piece: free corners, slant, points and opacity (2026-12-14)

- **The look, 32 bits:** a look whose bit 31 is set holds its values: the corners' radius in
  bits 0–6 (0 to 63 units, 64 a pill), the slant in bits 7–13 (−40 to 40 % of the height, stored
  plus 40), the points in bits 14–19 (0 to 50 %), and the opacity in bits 20–26 (0 to 100 %,
  stored as 100 minus it, so 0 is opaque). Bits 27–30 are 0. A look below bit 31 is the packed
  look of before (indexes into the presets), so no brick is rewritten and no migration is needed:
  the `look` column has no CHECK. `packFreeLook` / `pack_free_look` store the old packing when
  every value is a preset's, so a look set from the presets is stored as it was before.
- **The chunk, version 19:** the looks' column is uint32 (8 bytes a look with its index);
  version 18 is still read. Changes take a look up to 32 bits, checked by `isLook` / `is_look`.
- **The GPU:** an instance keeps 28 bytes; its look is a uint32 at its offset 24, the lock in its
  bit 30 (which the look never uses). The shader reads both forms and draws any radius, slant,
  points and opacity.
- **The inspector:** Opacity, Corners, Slant and Points each keep their presets as buttons, then
  a slider and a number field (Enter, ↑ and ↓, or leaving the field applies it; a drag of the
  slider applies when let go, one step of the history). The state gives the values themselves:
  the radius in units, the slant, points and opacity in percents.
- **Agents:** a shape is named by what its values draw (`rounded` from a radius of 16).
- **Not changed:** the Lines row of the panel still overflows its width at the panel's narrowest;
  the inspector per element (step 4 of the plan) takes it.

### Step 3, second piece: free border width (2026-12-14)

- **The width, in half units:** a border takes any width from 0 to 12 units by half units
  (`borderWidth`, 0 to 24 half units, `MAX_BORDER_HALVES`). The presets stay: None, Thin
  (1.5 units) and Thick (3 units) are `border` 0, 1 and 2 with `borderWidth` 0. A width of its own
  is stored with the preset nearest in `border` (Thin under 2.5 units, Thick from it), so what
  reads only `border` still draws a border close to it. `borderOfWidth` / `border_of_width`
  give the pair from a width, `borderHalves` / `border_halves` the width from the pair.
- **Changes:** `borderWidth` is a new field, optional on create. A width other than 0 sets both
  fields; a `border` sent alone sets `borderWidth` back to 0, so a preset always means its own
  width. The page and the server apply the same rule.
- **The store:** the `brick` and `brick_change` tables have a `border_width` column (migration
  `20270112000000_free_border_width.sql`, CHECK 0 to 24).
- **The chunk, version 20:** after the paints, a sizes column laid out like them: the bricks
  with a width of their own, two bytes each (the width in half units, then the text's own size,
  below). Version 19 is still read.
- **The GPU:** an instance keeps 28 bytes. Its angle is now a uint16 of 65 536 a turn, as the
  chunk already held it (no precision lost), which frees two bytes: the border's width in half
  units, always written (its preset's or its own), and the text's own size (the next piece). The
  shaders of bricks and pictures read the width from it; the frame layouts and the selection's
  outline use it too, on the page and on the server.
- **The inspector:** Border keeps None, Thin and Thick, then a slider and a field in units, by
  half units. The history undoes a width as any other field (and now the look and the rich flag,
  which it left out).
- **Agents:** they still set the presets only.

### Step 3, third piece: free text size (2026-12-14)

- **The size, in units:** a text takes any whole size from 8 to 128 units (`textPx`, 0 for its
  preset's), as the spec planned. The presets stay: S to XL and H3 to Display are `textSize` 0 to
  7 with `textPx` 0. A size of its own is stored with the preset of its band in `textSize`: the
  largest preset at or below it, S below S (20 is stored with L, 18). A preset's size is stored as
  that preset; a `textSize` sent alone sets `textPx` back to 0. The page and the server apply the
  same rule (`textOfSize` / `text_of_size`, `isTextPx` / `is_text_px`).
- **A size code:** the functions that took a size's index (the layout of texts, titles, the hit
  test, the server's lettering, thumbnails and raster) now take a code: 0 to 7 is a preset's
  index, 8 to 128 a size of its own in units. The two ranges never meet, so their signatures did
  not change; `textSizeCode` / `text_size_code` makes it from the pair, `textUnits` /
  `text_units` gives its size. A rich text's title line is a size up: the next preset, or the
  first preset above a size of its own (`textSizeUp`).
- **The store and the chunk:** a `text_px` column on `brick` and `brick_change` (migration
  `20270113000000_free_text_size.sql`, CHECK 0 or 8 to 128). The chunk stays version 20: the
  sizes column's second byte, kept until now, holds it, and a brick with only a size of its own
  is listed there too.
- **The GPU:** the instance's byte kept for it (offset 23) holds the size of its own. The texts
  are still drawn in a layer a preset, shown once that preset is readable: a size of its own goes
  in its band's layer, so a text from 8 to 11 units shows with S, a little before it is readable.
  A frame's title packs its code and its frame's width as -(1 + code + 256 × width), exact in a
  float32 since a frame is 2047 wide at most.
- **The inspector:** the Text (or Title) row keeps S, M, L and XL, then a slider and a field in
  units; the Headings row keeps its four presets. A size of its own presses no preset. A box not
  sized by hand grows to its text when its size grows, as with a preset.
- **Agents:** a `textSize` given in units is kept as given (8 to 128) instead of rounded to the
  nearest preset; a brick's size is read back in units.
