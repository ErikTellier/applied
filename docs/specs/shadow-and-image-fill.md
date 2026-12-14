# A shadow on any box, a picture as a box's fill

- **Status:** Approved (2026-12-14), with the proposed answers to the open questions.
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
