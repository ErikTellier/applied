# A shadow on any box, a picture as a box's fill

- **Status:** Built (2026-12-15), see
  As built.
- **Depends on:** images (`docs/specs/images.md`), notes' shadow (`docs/specs/note.md`), shape
  settings and free values, the Storage of `docs/specs/figma-like-pocs.md` (`shadow`, `imageFit`,
  `image` on a box). Wave 2.
- **Place in the plan:** item 4 of the user's list, 2026-12-14: "ombre et image en remplissage".
- **Design:** a Shadow section and an Image fill row, to add to the Box panel of
  https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW.

## Objective

Two looks every product screen uses: cards lifted by a soft shadow, and pictures cut to a shape (an
avatar in a circle, a product photo in a rounded card).

## Use cases

1. **A card's shadow:** a box gets a shadow of y 4, blur 12, `#1D212626`. It is drawn under the box,
   outside it, at every zoom where the box is drawn.
2. **An avatar:** an ellipse 48 × 48 gets a picture as its fill (cover). It shows the photo cut to
   the circle, with its border over it.
3. **A product photo:** a rounded rectangle with corners 12 and a picture fill, contain: the whole
   photo shows, the box's fill colour around it.

## Key functionality

1. **Shadow** (`shadow`): x and y offsets (−64 to 63 units), blur (0 to 64), colour and opacity.
   One shadow per box; presets Small (0, 1, 3, 10 %), Medium (0, 4, 12, 15 %), Large (0, 12, 32,
   20 %). Any box shape, notes (whose fixed shadow it replaces when set), frames, pictures, icons;
   not free texts, strokes or arrows. It follows the box's outline (corners, slant, points,
   figures) and its angle.
2. **Image fill:** any box shape takes a picture (`image`), dropped on it or picked from the Fill
   row's menu ("Picture…"); `imageFit` cover (cut to fill) or contain (whole, centred, on the
   fill colour). The fill row shows the picture's thumbnail and its fit. Removing it gives the
   colour back. Today's picture brick is unchanged.
3. **Drawn everywhere the box is:** the board, the live layer, the page thumbnails and portals
   (the picture as its average colour cut to the outline in the preview tiles and thumbnails, as
   pictures are there today). Preview tiles draw no shadow (a box is under a pixel there).

## Technical requirements and design

- **Shadow:** the brick shader's note shadow (`shadowLayer` in `board-bricks.ts`) generalised to
  the instance's bytes 28-31; the quad's margin and `MAX_REACH` (`levels.ts`) grow by the shadow's
  reach; culling and hit testing unchanged (a shadow is not picked). `thumbs.rs` paints it.
- **Image fill:** `board-images.ts`' shader gains the outline distance of `board.look.ts` (rounded
  box, ellipse, diamond, look outline, figures), mirrored from `board-bricks.ts`, cover and contain
  UVs; the brick shader draws the border and text over it, the image mesh under the brick's border;
  the textured pool (`MAX_TEXTURED`) counts these too. `brickRule` / `brick_rule` let a hash sit on
  a box. `raster.rs` and `thumbs.rs` paint the average colour inside the outline.
- **Inspector:** a Shadow section (+ to add, a row: swatch, hex, %, then x, y, blur fields) in
  `ui/inspector/sections.tsx`; the Fill row's menu gains Picture….

## Acceptance criteria

1. A board made before is drawn exactly as before, notes' shadows included.
2. The three use cases draw as written, turned too, at 25 %, 100 % and 400 %.
3. 1 000 000 bricks of which 100 000 have a shadow: the bench's figures stay within the baseline's
   tolerance; 400 picture fills on screen keep the frame time.

## Out of scope

- Several shadows, an inner shadow, blur of the box itself, a picture's crop and position inside
  the box, gradients.

## Open questions

None.

## Validation

- `pnpm check`, `pnpm check:full`, `pnpm bench:quick` (rendering).
- In the running app: a card with a shadow, an avatar and a product photo, zoomed and turned.

## As built

The bench is level with `dev` on the same PC, see the plan's As built (`figma-like-pocs.md`, Wave 2).
Criterion 3, on the bench's own board (`BENCH_SHADOWS`: 100 000 shadows and 130 000 picture fills
among 1 000 000 bricks, 2026-12-16): panning over about 3 000 bricks on screen, median 16.7 ms and
0.8 % of frames dropped; zooming out and in, 16.7 ms and none. 119 pictures were drawn with their
texture at the pan's end, the others in their average colour, so 400 textures at once are not
measured.

- **A pass of its own for the shadows**, rather than the brick shader's note shadow with a wider
  quad: a wider quad and its distances would have been paid by every brick. `shadows.ts` gathers a
  chunk's bricks with a shadow from its extras, and `board-bricks.ts`' `SHADOW_PASS` draws them as
  a second mesh, over the same outline function. A chunk without shadows has no mesh, and the
  bricks' quad is unchanged. A note's fixed shadow is drawn as before; a mark in the border's byte
  (`OWN_SHADOW_FLAG`) turns it off for a note that has its own, and it returns with that one
  removed.
- **The order:** the shadows are drawn after the bricks, the pictures and the icons, at their
  brick's depth, so a shadow falls on what is below its brick and never on what is above. It also
  falls over the lower bricks' border, not over the lower texts, drawn after it.
- **The offsets turn with the brick**, as a note's shadow does. A shadow is not drawn where its box
  is under 2 px, or its reach under half a pixel.
- **An icon's shadow is its silhouette's** (`board-icons.ts`), its blur made of samples; the
  thumbnails paint the one of its square.
- **Picture fills** (`board-picture-fills.ts`): a box with a hash leaves the bricks' mesh (a mark,
  `PICTURE_FLAG`) and is drawn by the pictures' layer, with the bricks' own outline and border
  code and the picture within. Its average colour stands in until it is loaded and past
  `MAX_TEXTURED`, over the whole box even when contained. The picture takes the fill's opacity.
- **Which shapes take a picture:** rectangles with every figure, ellipses, and now diamonds
  (`hasImageFill` / `has_image_fill`, a rule of the code alone: no migration). Notes and frames
  still refuse one.
- **Dropping:** one picture dropped on an unlocked box fills it. Several at once, or a paste, land
  as pictures, as before.
- **The inspector:** the Shadow section has + (Medium), the presets, the colour with its opacity,
  X, Y and the blur. An opaque colour chosen keeps the shadow's opacity. Each new pair of colour and
  opacity is a colour of the board (docs/specs/free-values.md), numbered by the server first.
- **The server:** `raster.rs` (tiles) and `thumbs.rs` (thumbnails) paint a filled box in its
  picture's average colour within its outline; the thumbnails also paint the shadows.
  `PAINT_VERSION` is 4, so the thumbnails kept are painted again.
- **Limit:** a shadow of offsets 0, no blur and the Ink packs to 0, which means none; it would not
  show anyway.
