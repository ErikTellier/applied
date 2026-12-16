# The looks the inspector lacks: gradients, sides, effects, text and pins

- **Status:** Approved on 2026-12-16, the recommended answer taken to each open question; built the same
  day, its three steps in parallel over a shared base.
- **Depends on:** the two modes and the layers (`layers-and-modes.md`), the shape settings
  (`shape-settings.md`, `free-values.md`), the shadow and the picture as a fill
  (`shadow-and-image-fill.md`), the border's colour (`stroke-colour.md`), the typography
  (`typography.md`), the containers and the clips (`layouts-without-limits.md`), the agents' tools
  (`mcp-visual-settings.md`). All built.
- **Place in the plan:** the second of three, asked on 2026-12-16 to "push the Figma-like tools
  further": the layers (built), **this one**, then linked variables and prefabs.
- **Design:** https://claude.ai/artifact/6D4FerWvFayDxHv3Bd61Q3

## Objective

An agent asked for a screen, or a person touching it up, meets the same walls: a button with a gradient,
a line under a header alone, a card rounded at its top only, a label in spaced capitals, a glass bar
over a picture, a button that stays at the right when its frame grows. Each is ordinary on a product's
screen and none can be made today without stacking bricks.

This step gives a box those settings. No new object, no new tool: values of the bricks that exist.

## What there is, and what is missing

| Part    | Today                                               | Missing, in this spec                                  |
| ------- | --------------------------------------------------- | ------------------------------------------------------ |
| Fill    | one colour with its opacity, or one picture         | gradients, several fills one over another              |
| Picture | cover or contain                                    | its place and zoom in the box, flipped                 |
| Corners | one radius for the four                             | one a corner                                           |
| Stroke  | width, colour, style, all around                    | the sides chosen                                       |
| Effects | one drop shadow                                     | several, a spread, inner shadows, blurs                |
| Object  | the fill's opacity alone                            | the object's whole opacity, with what it holds         |
| Text    | family, weight, size, line height, left to right    | letter spacing, capitals, top to bottom, lines at most |
| Layout  | row, column, grid, hug, fill, absolute, min and max | pins: what a child follows when its frame is resized   |

## Use cases

1. **A call to action:** a button goes from violet to blue, left to right, with a soft violet shadow and
   a light line inside its top edge.
2. **A hero:** a photo fills a card, a gradient from clear to black over it, and the title is readable.
3. **A table's header:** a row has a line under it and nowhere else.
4. **A sheet:** a panel at the bottom of a phone is rounded at its top only.
5. **A section's label:** 11, semi-bold, in capitals, spaced by 6 %.
6. **A glass bar:** a tab bar over a photo blurs what is behind it.
7. **A card's text** shows two lines at most, then "…".
8. **A frame made wider:** its close button stays at the right, its field stretches.
9. **A disabled group:** a frame at 40 %, all it holds with it.

## Key functionality

Everything here is in **Advanced**. Simplified does not gain a setting: its last line counts these as it
counts the others, and it shows the first fill's colour.

### Step 1: fill, corners, stroke, opacity

1. **A fill is a colour, a gradient or a picture.** The colour's popover gains three icons at its top,
   one a kind.
2. **Gradient:** linear, at an angle, or radial, from the centre. 2 to 6 stops, each a place (0 to
   100 %), a colour and its opacity, on a bar: a press adds one, a drag moves it, dragged off or Delete
   removes it. A button turns the gradient round. The angle is a field.
3. **Several fills:** the "+" of the Fill section adds one over the others, 4 at most. Each is a row: its
   swatch, its value, its opacity, an eye, a "−". Rows are dragged to change their order. One
   picture at most among them.
4. **Corners one by one:** a button by the Corners field opens four fields, as Padding by side does. The
   field shows "Mixed" when they differ. Rectangles and frames; a frame that clips cuts along them.
5. **A picture's place:** in a box or on a picture, Crop (a double press on the board, or the button in
   its row) shows the whole picture faint around the box: a drag moves it, the wheel zooms, from 100 to
   800 %. Enter keeps it, Escape does not.
6. **Flip:** two icons beside the turn, left to right and top to bottom, for pictures, icons and shapes.
   The text is never flipped.
7. **The stroke's sides:** four icons, top, right, bottom, left, all pressed at first. For rectangles and
   frames. With a side off, the corners beside it carry no line.
8. **Opacity of the object**, in the Layout section: its fill, stroke, text and shadow together, and what a
   frame holds. The fill's own opacity stays in its row. Two children that overlap in a frame at 40 %
   show through one another (see Open questions, 2).

### Step 2: effects

9. **"Shadow" becomes "Effects":** a list as the fills', 4 at most. "+" adds a drop shadow; a row's menu
   changes its kind: drop shadow, inner shadow, layer blur, background blur.
10. **A drop shadow** gains a spread (−32 to 64). Several are drawn one under another. **An inner shadow**
    has the same fields.
11. **Layer blur** (0 to 64) softens the box itself, its fill and stroke: a glow, a soft shape behind a
    title. Its text stays sharp. One a brick.
12. **Background blur** (0 to 64): what is behind the box is seen through its fill, blurred. One a
    brick. 8 are blurred at once, the largest on the screen; further, and past the level where a box is
    under 24 px, the box is drawn with its fill alone.

### Step 3: text and pins

13. **Letter spacing** (−10 to 50 % of the size), a field beside the line height.
14. **Capitals:** as typed, UPPER, lower, Title. What is typed does not change, only how it is drawn;
    the search finds either.
15. **Top to bottom:** three icons, top, middle, bottom. Middle for a shape and top for a free text, as
    today.
16. **Underlined and struck through**, per line, beside Bold and Italic, as `rich-text.md` does its styles:
    `__…__` and `~~…~~`.
17. **Lines at most** (1 to 20, none by default): the text is cut there with "…". The editor shows it whole.
18. **Pins:** for a child in a frame without a layout, or placed absolutely in one with a layout. A small
    square in the Layout section, as Figma's: press its edges. Across: left, right, both (it stretches),
    centre, or scaled. The same up and down. Left and top by default, as today.
    - Resizing the frame, by hand, by its own layout or by an agent, moves and stretches its children so, at
      any depth, in one step to undo.
    - **Nothing pinned, nothing changes:** a frame made before keeps its children where they are.

### Everywhere

19. **Drawn the same wherever the box is:** the board, a brick just changed, the cards and thumbnails.
    In the preview from afar, a fill is its average colour and effects are not drawn, as a shadow today.
20. **Copy, paste, duplicate, undo** carry every value. **Several objects selected:** a section whose lists
    differ shows "Mixed", and "+" replaces them, as Figma.
21. **The agents** set and read each one in `edit_whiteboard`, `draw_diagram` and `read_whiteboard`:
    `fills`, `corners` as a number or four, `stroke.sides`, `effects`, `opacity`, `letterSpacing`, `case`,
    `verticalAlign`, `maxLines`, `pins`, `flip`, `crop`. Today's fields keep their meaning: `fill` is the first
    fill, `shadow` the first drop shadow. Today's `opacity` is the fill's: it stays so, and the
    object's is `layerOpacity`.

## Technical requirements and design

### Data

- **One column, `brick.style_more`** (TEXT, '' for none), as `layout_more` is for layouts: words and
  numbers in a fixed order, so that the same look is always the same text
  (`fills:l,90,0,12,100,100,40,100 corners:24,24,0,0 sides:b`). 1 000 characters at most. The two
  languages read and write it in `board.style-more.ts` and `style_more.rs`, over a shared fixture
  (`styles.json`). In `brick_change` too, and in a change as `styleMore`.
- **What a column holds already stays there and is the first of its list:** the colour, the picture, the
  one radius, the first drop shadow. The text lists what lies over them. A change of `fill` or
  of `shadow` alone therefore keeps its meaning, and a board made before needs no rewriting.
- **Colours are the board's paints** (`free-values.md`), numbered by the server.
- **The chunk stays at version 24:** its list of bricks with settings already carries two optional
  texts, each behind a bit; the style is a third, behind bit 5. A chunk with none is byte for byte
  what it was. The compression of the answer takes care of a hundred buttons alike.

### Drawing

- **A brick pays nothing for what it does not use.** The GPU's instance stays at 32 bytes. Bricks with a
  style leave the bricks' mesh, as those filled with a picture do (`PICTURE_FLAG`), and are drawn by a
  layer of their own, `board-styled.ts`, with the same outline and border code. A chunk without any has
  no such mesh.
- **A table of styles:** one texture, a row of texels a distinct style, shared by the whole page and
  counted. A styled brick's instance names its row. A hundred buttons alike hold one row, and
  changing one brick writes its instance alone.
- **Each brick is drawn at its own depth**, as the pictures' are, so the order of the board holds
  between the layers.
- **The object's opacity** goes down the frames by the table of the clips (`clips.ts`), which already says
  what holds what: a slot gains the product of the opacities above it. Fading a frame writes the slots of
  the frames in it, not its bricks. Texts, icons, strokes and arrows read it as they read the clip.
- **Effects:** drop shadows join the pass of `shadows.ts`, one instance a shadow. Inner shadows and the
  layer blur are distances in the styled layer. No texture is made for them.
- **Background blur** is the one effect that reads what is drawn. The page is drawn up to the box's depth, its
  region copied at a quarter of the size, blurred in two passes, then read by the box. Nothing is
  allocated when no box on the screen asks for it.
- **The see-through and the depth:** a styled fill writes its depth as any body does. What shows through
  follows the rule of today (`mcp-visual-settings.md`, As built).
- **The text:** the letter spacing and the case enter the layout of the glyphs (`text-layout.ts`) and its
  counterpart `fit_box`, so heights agree; the HTML texts use the browser's own.
- **The server:** `raster.rs` takes the average colour; `thumbs.rs` draws gradients, corners, sides and
  drop shadows, not the blurs.

### Pins

- `pins` is a word of `layout_more`, beside what a child asks of its frame. `layouts.ts` and
  `agents/layout.rs` place the children when a frame's size changes, over the cases of `layouts.json`.

### The inspector

- `sections.tsx` (1 500 lines) is split: `fill.tsx`, `stroke.tsx`'s counterpart for boxes, `effects.tsx`,
  `typography.tsx`. One list component for fills and effects.
- The gradient's editor and the crop are loaded when first opened. The first JavaScript must not grow by more
  than 6 kB over the whole spec.

### Performance

- Two scenarios join the bench at 1 000 000 bricks: 100 000 with a style (a third gradients, a third sides
  and corners, a third two shadows), panned and zoomed; a screen with 8 background blurs, panned.
- Aimed at: a median frame of 16.7 ms at most and under 1 % dropped in both; every other figure within the
  baseline's tolerance.

## Order

The user asked on 2026-12-16 for the three steps to be built in parallel. They all write the same
column, the same chunks and the same inspector, so a **base** comes first, then the three steps at
once, each on its own branch from it, merged one after another.

0. **The base:** the text `styleMore`, whose words already cover the three steps, read and written in
   both languages; its column, its place in the chunks, the changes, the undo; the inspector's
   sections in a file each. Nothing is drawn differently.
1. **Fill, corners, stroke, opacity** (items 1 to 8), with the styled layer.
2. **Effects** (items 9 to 12).
3. **Text and pins** (items 13 to 18).

## Acceptance criteria

1. The nine use cases, in the running app, made by hand and by an agent's call.
2. A board made before gives the same pixels at three zooms.
3. Each setting is drawn the same just changed, reloaded, and once baked, at 25, 100 and 400 %.
4. Each change is one step to undo, and is carried by a copy to another page.
5. The bench passes against its baseline, its two new scenarios included.
6. Every control has a name and is reached by the keyboard: the stops of a gradient by the arrows.
7. Simplified shows none of them, and counts them.
8. `pnpm check:full` passes.

## Out of scope

- **Linked variables and prefabs:** the next spec. Colours stay copied values here.
- Blend modes, masks by any shape, gradients on a stroke or a text, angular and diamond gradients, a
  stroke inside, centred or outside: each is little used on a product's screen.
- Drawing paths, joining shapes, export to other formats.
- Turning a frame with what it holds (`rotation.md`).
- Sticky and scrolling children, links between screens: with prototyping.

## Open questions

1. **Is background blur worth it?** It is the one setting that needs a new kind of drawing, and the likeliest
   to cost frames on a small PC. Recommended: yes, last of step 2, limited to 8 at once, and left out if the
   bench says no.
2. **A faded frame whose children overlap:** shown through one another, or as one picture faded whole, as
   Figma? The second needs a texture a frame. Recommended: shown through; overlapping children in a
   faded frame are rare.
3. **Pins keep a child at the left by default, even in a new frame?** Recommended: yes, nothing changes
   for a whiteboard's frames.
4. **Four fills and four effects at most?** Recommended: yes. Beyond, the look is better as a picture.

## Validation

- Unit tests in both languages on shared fixtures: the style's text, the chunk, the pins.
  On the front: the gradient's stops, the lists, the styles' table, "Mixed", the count of Simplified.
- Server tests: the migration, each field of the agents set, read and undone, the thumbnails.
- E2E: a gradient made, reloaded, undone; a side taken off; corners one by one on a frame that clips; a frame
  faded; a child pinned right while its frame is dragged wider; a text cut at two lines.
- In the running app: the gallery's "Visual POC" gains the nine use cases, looked at in both modes.

## As built, step 1

Items 1 to 8, with what items 19 to 21 ask of them.

- **Where it lives.** The page: `board-styled.ts` (the layer), `style-table.ts` (the shared texture),
  `styled-bricks.ts` (which bricks leave the mesh), `styles-glsl.ts`, `fill-list.ts` and `look-state.ts` (the
  fills as one list, what several bricks share), `crop.ts`; in the inspector `look-list.tsx` (the list, which
  knows nothing of fills: the effects can take it), `gradient-editor.tsx`, `restyle.ts`. The server:
  `looks.rs` (the same outlines, sides and fills for the preview and the thumbnails),
  `agents/looks.rs`. Both languages: `board.corners.ts`, `corners.rs`.
- **What leaves the mesh.** A listed fill, corners, sides or a flip that changes what is drawn. A hidden fill
  alone, an opacity alone, and what a shape does not take leave the brick where it was.
- **Four fills in all**, the first one included, in the inspector and for the agents. `styleMore` itself could
  hold four over the first.
- **An object's opacity** is a slot of the clips' table, made for a frame and an opacity and shared by the
  bricks that have both. On the server it is one more clip, without edges, in the brick's chain.
- **Flip:** a rectangle, ellipse, diamond or figure, a picture and an icon. Not a note nor a frame: a note's
  shadow and a frame's title have a side. The hover's outline follows the flip. **Arrows do not yet:** one tied
  to a flipped figure ends on the outline it had before, as its ends read the packed look alone.
- **The last side taken off takes the stroke off**, and "+" gives it back with its four sides.
- **Crop:** a double press opens it on a picture, and on a box filled with one that has no text; on a
  box with a text it writes, as before, and the button in the row crops. A picture seen whole ("Contain") has
  nothing to crop: the button says so.
- **The agents' `fills`** is the whole list, the lowest first. Read back, it replaces `fill` and
  `opacity` when there is more than one colour to say. `fill` alone still sets the first fill; `opacity` alone is
  refused when that first fill is a gradient, whose stops have their own.
- **The preview's pictures:** baked again after a change, a picture is now its average colour, as
  after a seed. It was black, or the box's own fill.
- **The inspector left the first script.** The page only needed the name of what is selected, and held the
  whole inspector for it: the name has its own file (`selection-tab.ts`) and the inspector loads with its
  panel. First JavaScript, gzipped: 411.9 kB before, 404.2 kB after.
- **Checked:** the diagrams' gallery and a board of 3 000 bricks drawn by the front of before and by this one
  are the same to the pixel, at three zooms each.

## As built, step 2

Items 9 to 12, with what items 19 to 21 ask of them.

**Drawing** (`apps/web/src/board/`)

- `effect-kinds.ts` says which effects a shape takes and what its look shows of them; `effects.ts` gathers
  them, in the live bricks' layout, a list a pass; `board-effects.ts` draws them, loaded at the first brick with a shadow or an
  effect. The instance of the
  bricks' mesh is still 32 bytes, and a chunk without effects has no mesh of them.
- **Which takes what:** every effect for a box, a note, a frame and a card; the two shadows for a picture;
  a drop shadow, without its spread, for an icon, as it is its silhouette's. A box filled with a picture is
  not softened. A free text and a stroke take none.
- **Drop shadows:** the first of the list stays in the `shadow` column while it can be held there (shown,
  without a spread), its opacity in its colour; every other one is in `styleMore`, its colour opaque beside
  its opacity. A shadow reaches 192 units at most.
- **An inner shadow** is drawn over the body at half a depth step, under its border and its text.
- **A layer blur** replaces the body by a softened one of its fill and its border, its brick taken out of
  the chunk's mesh as a box filled with a picture is (`PICTURE_FLAG`). Its shadows are softened with it. A dashed
  border is softened as a plain one.
- **Background blur** (`board-backdrop.ts`, loaded at the first box that asks for it): the page is drawn in
  parts, by windows of depth, each copied, blurred in two passes and read by its box before what is over
  it is drawn. The copy is at a share of 1 to 1/32, from the blur's radius on the screen, rather than always
  a quarter: a small blur stays smooth and a large one costs no more. 8 boxes at most, the largest;
  nothing under 24 px; its textures are freed 2 s after the last one leaves the screen.

**Where a blurred background differs from the rest**

- While one is on the screen, every text is drawn by the GPU rather than by the browser, so that it can be
  behind the box.
- What a page card shows of its page, and the insides of frames, are drawn over a blurred box that covers
  them, not behind it.

**The inspector**

- `effects-section.tsx` lists them, the highest first, in Advanced alone. A row: a grip (dragged, or ↑ and ↓), its
  kind, its settings, its eye, its −. The kind's menu also holds the shadow's three presets. One row is
  open at a time. + gives the Medium shadow over the others.
- A press writes the whole list to every box selected, in one step to undo (`effect-edits.ts`); a colour new to
  the board is numbered first, by the engine's `editPainted`, which takes any edit in such colours: step 1
  may use it for its fills and its stops. It replaces `shadowEdits`.
- **The first JavaScript goes from 411.9 to 397.9 kB compressed.** The page imported one function of the
  inspector, which brought the whole of it in the first script; it is now a file of its own
  (`selection-tab.ts`), and the inspector is loaded with its panel, as was meant.
- Step 1's list of fills may take its markup and its classes (`insp-look…`).

**The agents** (`agents/effects.rs`)

- `effects` is the whole list, from the lowest to the highest: `dropShadow`, `innerShadow`, `layerBlur`,
  `backgroundBlur`, with `x`, `y`, `blur`, `spread`, `color`, `opacity`, `hidden`. `shadow` sets and reads the first
  drop shadow shown, wherever it is held, its spread kept.
- `thumbs.rs` paints every drop shadow with its spread, and no other effect.

## As built, step 3

Items 13 to 18, with what items 19 to 21 ask of them.

- **Top to bottom:** unset is the middle for every text, a free one too. Its box hugs its lines, so the top
  and the middle are the same place there, and no pixel of an older board moves. The middle is never written.
- **Frames' titles and page cards' names** take none of the five looks of a text; the inspector shows no field
  for them and an agent is refused. A selection with one of them shows no field either.
- **Title** raises the first letter of each word and leaves the others as typed. An apostrophe is inside
  its word, a hyphen is not: `l'été à saint-jean` is drawn `L'été À Saint-Jean`.
- **Letter spacing** is added after each letter but a line's last. An underline and the rule through a line
  go on past that last letter by it, as the browser draws them.
- **Lines at most** counts a rich text's rows, dividers included. A box that hugs is as tall as the lines
  shown, and as wide as all of them, so that it does not jump when its text is opened.
- **Underlined and struck through** mark a whole line, as Bold does; Ctrl+U and Ctrl+Shift+X. They are
  shown in Advanced alone. A rule is a pixel thick at least on the screen, and lighter when it should be thinner: at
  25 % it fell between two rows and was not drawn. A divider, drawn the same way, gains it too, at zooms under
  100 %.
- **Pins:** `pins:<across>,<down>`, each `start`, `end`, `both`, `centre` or `scaled`, the last word of
  `layout_more`. `pin_side` places a side in both languages, over `layouts.json`; `pins.ts` and
  `agents/pins.rs` apply it.
  - What follows the start keeps its place on the board, so dragging a frame's left edge leaves it.
  - An icon and a pencil stroke are moved, never stretched. A text's height is its lines' in its new width. A
    width that hugged its text is Fixed once it is to stretch.
  - A locked child, and one the same change places or makes, stay where they are.
  - In one gesture, places are worked out from its start: a frame made small then large gives them back.
  - Beside the square, two menus say what is followed in words, with Center and Scale, which have no edge.
- **Agents:** `pins` is `{ across: left | right | both | center | scale, down: top | bottom | both | center |
scale }`. `case` is `typed`, `upper`, `lower` or `title`; `maxLines: 0` takes the limit away. An agent giving a
  frame with a layout another size now has it placed again, as by a person's drag: it was left as it was until its next
  change.
- **The same on both sides:** `text-looks.json` holds the lines, the heights and the widths of sixteen texts,
  checked by the page and by the server. The thumbnails are painted again once (`PAINT_VERSION` 5).
- **The first JavaScript:** 393.6 kB compressed, 405.7 before. The step alone made it 410.0: one name
  read by the page (`selectionTab`) brought the whole inspector into the first script, though it is meant to be
  fetched once the board is shown. The name is in `selection-tab.ts` now.
- **A board of before:** four pages of the gallery, drawn by the front of the base and by this one, have the same
  pixels at 25, 100 and 400 %. The bench was not run here.

## As built, the three together

- **An effect follows its brick's style.** An instance of an effect is a live brick's, then the place of
  its style in the styles' table, so the shadows, the softened body and the blurred background read its
  corners, its sides, its flip and its fills there, as the styled layer does (`FILLS_GLSL`, `SIDES_GLSL`). A
  flipped box keeps its shadow on the side it was asked on. With some sides alone, an inner shadow starts at
  the box's edge, under the sides drawn.
- **One layer draws each body:** a softened one is the effects' alone, its style read from the same place.
- **The object's opacity** fades its effects with it, by the clips' table, once. A box in a faded frame lets
  its blurred background be seen too, even under an opaque fill.
- **A box with a blurred background is a styled brick**, drawn after the pictures: where it is not blurred
  (under 24 px, or past the eighth), its fill is still seen over the photo behind it. A box whose fill alone is
  seen through, without a style, still hides a picture under it, as before this spec.
- **The gallery's "Visual POC"** has a third screen, "Looks", with the nine use cases, drawn by the
  agents' calls (since 2026-12-17 `gallery-looks.json`, the page "Looks" under it), and three bricks with a style and an effect at once.
- **The programs are compiled apart from the frames** (`board-programs.ts`). PixiJS waits for a program at the
  first draw that uses it, up to 0.5 s each: the first opening of the "Visual POC", on a browser that had
  none in its cache, froze three times, for 3.5 s in all. The driver is now given them first, on its own threads
  (`KHR_parallel_shader_compile`), and what they draw stays out of the frames until they are done; the rest
  of the page shows and answers meanwhile. Those of the styled bricks are compiled 1.5 s after the opening,
  so a first gradient does not take its brick off the screen. A first layer blur may, for a moment.
- **The inspector reads 1 000 bricks at each press:** it looks for a brick first in the chunk of the one
  before, reads each distinct style once, and stops at the first brick that differs. The panel is drawn again
  only when the lists in its state changed too, down to a gradient's stops. An undo leaves out the fields its
  step did not change before anything else.
- **Figures** (2026-12-16, `docs/bench/2026-12-16.md`): 100 000 styled bricks among 1 000 000, and the 8 largest of
  5 000 blurred panes, pan and zoom at 5.6 ms a frame, under 0.1 % dropped. Filling, undoing and stacking
  1 000 bricks take the script no longer than on `dev` before this spec (profiles of the same evening).
