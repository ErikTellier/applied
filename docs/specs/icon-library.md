# Icon library: line icons, searched and placed

- **Status:** Built (see As built)
- **Depends on:**
  - the brick and its chunks (`docs/specs/brick.md`, done): an icon is a brick of a new shape, its
    name its text;
  - the order, groups, rotation, lock (their specs): an icon takes part in each;
  - the images' textured quads (`docs/specs/images.md`): icons are drawn the same way, from an
    atlas.
- **Place in the plan:** the last of the seven engine features in the order asked on 2026-12-10,
  and the last of the diagram features validated on 2026-12-09 ("icons").
- **Design:** the render proposal, https://claude.ai/artifact/PzUSuae6JLmnk9HNpEtuz9, artboard
  "7. Icon library".

## Objective

An architecture diagram reads faster with a database drawn as a database, a user as a user. Eraser
and Miro offer an icon library. The tool bar shows Icon library (I) as "Coming soon". This step
opens a searchable library of about 1 500 line icons from Lucide (ISC licence) and puts the one
chosen on the board, as an object of one of the eight colours, sharp at every zoom.

It stays fluid at 1 000 000 bricks: an icon is a brick whose text is its name; the icons on screen
are drawn from an atlas made on the page, a few sizes per icon, so an icon costs a quad.

## Use cases

1. **A person adds a database:** I, "data" typed, the database icon clicked: it lands at the view's
   centre, 64 units square, selected; I closes the library.
2. **A person drags icons in:** with the library open, three icons dragged one by one next to three
   boxes.
3. **A person colours an icon:** Blue in the inspector.
4. **A person reuses:** "Recent" shows the last icons placed.

## Key functionality

1. **The library.** I, or the tool bar's button, opens a card above the tool bar (the redesign of
   2026-12-11, canvas "Icon library popup"): a header (its title, the icons' count and Lucide's
   credit, a close button), a search field (focused), the chips on one line that scrolls
   (Suggested, Recent, All, and Lucide's categories), and a grid of icons, eight a row, scrolled,
   20 px, a stroke of 1.75. Suggested, the chip it opens on, shows the icons placed last, then a
   choice of icons for diagrams (database, server, cloud, user…), each under its title. Typing
   searches every icon, by name and tags, as each key is pressed, the count of results as the
   grid's title; arrows and Enter pick with the keyboard. Under the grid, the icon pointed at (or
   chosen with the keyboard) is shown larger with its name and tags, beside "↵ Place, or drag onto
   the board". Escape, I, the close button or a click anywhere outside the card closes it.
2. **Placing.** A click places the icon at the view's centre and closes the library; a drag places
   it where it is dropped and leaves the library open. An icon is 64 by 64 units, Ink.
3. **As an object:** resized square (its sides equal; 16 to 2 047), coloured (the eight colours),
   moved, copied, ordered, grouped, turned, locked, undone; arrows anchor to it. The inspector shows
   its name, "Icon", Colour, and "Replace icon…" (opens the library; the pick replaces the name).
4. **Drawing:** stroked lines of the icon's colour, the stroke 2 / 24 of its side as Lucide draws
   them; sharp at every zoom; in the preview tiles, a light square of its colour.
5. **Licence:** Lucide's licence is shipped with the front and listed in the app's notices.

## Technical requirements and design

### Data and API

- **Shape 8, Icon:** the brick's text is the icon's name (`database`, `user`), at most 64
  characters, `[a-z0-9-]`; fill 0, border 0; sides equal. The brick rule checks the name's form,
  not that the name exists (an unknown name draws a dashed square with "?").
- **No new column, no new chunk format** beyond the shape (format 9 holds shapes to 255).

### Front

- **`packages/icons`:** a script (`pnpm icons`) turns a pinned version of `lucide-static` into
  `icons.json` (each icon's name, tags, category and its SVG path data), committed with the
  licence; loaded by the page on the first icon to draw or the first opening of the library
  (about 150 KB compressed).
- **`icon-atlas.ts`:** icons drawn into an atlas texture (2 048 × 2 048, white strokes on clear)
  with `Path2D` on an `OffscreenCanvas` in a worker, at three sizes (32, 128, 512 pixels), the size
  chosen nearest above the icon's size on screen; least recently seen cells dropped when full.
- **`board-icons.ts`:** the icons of a chunk drawn as quads at their depth from the atlas, tinted
  by their colour in the shader, turned by their angle (the images' pass, another texture).
- **`ui/icon-library.tsx`:** the card, its search (a prefix and substring match over names and
  tags, ranked name first), its chips, its grid virtualised (only the rows in view rendered), the
  drag onto the board.
- **The tool bar:** Icon library gets its own tool state (`library`), opening the card.

### Server

- `raster.rs` paints an icon as a square of its colour at 30 % over the background.
- The seed gains `--icons <n>`.

### Performance

- The atlas is drawn off the main thread; a frame with no new icon in view does no atlas work.
- The bench gains a scenario: 10 000 icons among 1 000 000 bricks, a pan and a zoom held to their
  thresholds; and the library opened and searched, each key's results shown within a frame.

## Tests and benchmark

- **Unit (web):** search ranking; the atlas's sizes and eviction; the placement; the inspector's
  rows; the icons' script output (names unique, paths parse).
- **Integration (server):** shape 8, the brick rule's name form.
- **E2E:** I, a search, a click places an icon (pixels of its strokes), a drag places another;
  colour, resize square, reload; Replace icon.
- **Bench:** the scenario above.

## Acceptance criteria

1. I opens a searchable library of Lucide's icons; a click or a drag places one.
2. An icon is an object of the board in every way, coloured, sharp at every zoom.
3. `pnpm check:full` passes, and the bench passes against its baseline.

## Out of scope

- Brands' logos and the cloud providers' official icons (their licences and trademarks).
- Filled or two-tone icons; an icon's own label (a free text does it).
- Icons uploaded by the person (an image does it).

## Open questions

1. **Lucide** (ISC, about 1 500 icons, the set tldraw and many tools use) is proposed. Tabler
   (MIT, about 5 000) is the other open choice, larger and heavier.
2. **The name as the brick's text** keeps an icon in the chunk, the clipboard and the history with
   no new field; a renamed icon in a later Lucide version draws as "?" until replaced.
3. **An atlas drawn on the page** from the paths, rather than one baked at build time: any size
   stays sharp, and the build needs nothing new.

## Validation

Approved by the user on 2026-12-10, with the choices of the open questions as proposed, to be built one after another in the order above.

## As built

- **The set:** `packages/icons` (`pnpm icons`) turns lucide-static 1.89.0 into `icons.json`: 2 181
  icons rather than the 1 500 foreseen (Lucide has grown), 760 KB, 184 KB gzipped, a chunk of its
  own loaded on the first icon to draw or the first opening of the library. Each icon keeps its
  name, tags and its shapes turned into path data. lucide-static has no categories, so the
  script makes ten from the names and tags (Development, Devices, People, Files, Communication,
  Charts, Arrows, Security, Commerce, Places). The licence travels inside `icons.json` and is shown
  in the card's foot ("Lucide · ISC licence", its text as the tooltip): the app has no notices page
  yet.
- **The data:** "No new column" held, but the database's check on the shape did not allow 8, so
  the migration `20261225000000_icons.sql` rebuilds the brick table with `shape BETWEEN 0 AND 8`,
  keeping its rows. The chunk's format is unchanged: an icon is drawn apart (the lettering's
  shape bits), and its name is left out of the chunk's texts the page draws (`chunkIcons`). The
  preview paints an icon as its colour at 30 % over the board.
- **The library's state:** a flag of the shell (`library`: closed, add or replace), not a tool:
  the board keeps the selection tool while it is open, so a drag from the card and the board's
  own gestures need nothing new.
- **The atlas:** one 2 048² texture, its three regions holding cells of 32, 128 and 512 pixels
  (1 024, 64 and 8 of them), each cell the icon's 24 units with 2 around. The 512 cells are blurred
  and thresholded in the shader, so an icon stays sharp past 512 pixels. A worker draws each cell
  (Path2D on an OffscreenCanvas); a region full gives back the cell seen least recently, never one
  wanted this frame or being drawn; another size of the icon stands in while one is drawn. An
  unknown name draws a dashed square with "?". The stats overlay shows the icons drawn and the
  cells held.
- **Resize:** a corner or a side keeps an icon square, the opposite corner (or the middle of the
  opposite side) in place, from 16 to 2 047 units; snapping is not applied to it. Scaled within a
  group, an icon takes the geometric mean of the group's two scales.
- **The seed** takes `--icons n`: `n` of the squares made icons, twelve names in turn. The bench's
  stand `bench-icons` (port 4335) holds 10 000 among 1 000 000.
- **The bench's scenario** pans and zooms as over the pictures, then types "database" in the
  library a key at a time. Measured on the laptop's screen, at 55 Hz that day: panning, median
  17.6 ms, p95 18.3 ms, 0.2 % dropped, 53 icons drawn; zooming, median 17.7 ms, p95 18.3 ms,
  0.2 % dropped, 12 cells held; from each key to the frame showing its results, 17.8 ms median,
  26.9 ms the longest. The medians are the screen's own frame (the pictures' scenario, run just
  after, gave the same 17.6 ms), so they fail the spec's 17 ms at that rate; the baseline was taken
  at 180 Hz and must be taken again there (`pnpm bench:baseline`).
- **The redesign (2026-12-11):** built from the canvas "Icon library popup". Two differences: the
  card has no point toward the I button (it stays centred over the tool bar), and an "All" chip
  is kept after Recent so the whole set can still be browsed. Lucide's credit moved to the
  header ("2,181 icons · Lucide", the licence as its tooltip). A press outside the card closes
  it, but on the button marked `data-library-toggle`, which closes it itself.
