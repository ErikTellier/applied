# Text sharpness: texts readable and sharp at every zoom

- **Status:** Approved (asked on 2026-12-11: "fait tout a la suite")
- **Depends on:**
  - the GPU texts (`docs/specs/brick.md`, Front: SDF glyphs, `board-glyphs.ts`, `brick-font.ts`);
  - the browser's texts (`docs/specs/html-texts.md`): from 8 px high, the browser draws them;
  - frames (`docs/specs/frames.md`): a frame's title above its top-left corner;
  - portals and portal zoom (`docs/specs/portals.md`, `docs/specs/portal-zoom.md`): the
    thumbnails painted by the server, the sharp one fetched as the zoom nears a portal.
- **Place in the plan:** after the portal zoom. A screenshot at 36 % showed "Zoom into a serv ce":
  too many moments where a text is blurred, eroded or illegible, and diagrams that are not sharp.

## Objective

A text the board shows is sharp at every zoom: it keeps every letter when it is small, its weight
does not jump when the browser takes it over, a frame's title stays readable from far away, the
canvas follows the screen's pixel density, and a portal's thumbnail shows real words rather than
grey bars.

## Use cases

1. At 38 %, a note's "Zoom into a service" keeps its "i": no letter vanishes.
2. At 21 %, the sprint board's columns are still named ("To do", "In progress", "Done"), and the
   notes' texts are clean small strokes, with no shimmer while panning.
3. Zooming in past 67 %, the notes' texts pass from the GPU to the browser with no visible change
   of weight or place.
4. The window is dragged onto a screen of another density, or the page is zoomed with Ctrl +: the
   board is drawn again at the new density, not stretched.
5. Zooming toward a portal, its picture reads "REST API", "Order handler", "In stock?" before the
   view crosses into it.

## Key functionality

- **No mipmaps on the glyphs' atlas.** An average of a signed distance field is not a distance:
  thin strokes erode (the root cause of "serv ce"). A glyph drawn smaller than its field is
  instead sampled at 4 points of the pixel (8 when very small), its outline pushed out by up to a
  tenth of a pixel so its stems stay whole.
- **The coverage's curve.** The GPU's coverage is raised to a power (TEXT_GAMMA, 1.55) for a text
  near the browser's threshold, so its weight matches the browser's at the switch; a small text
  keeps its full coverage.
- **Frames' titles at a minimum size.** A frame's title is drawn at least TITLE_MIN_PX (11) high
  on the screen, growing about its bottom-left corner up to TITLE_MAX_GROWTH (4) times its size,
  cut at the frame's width. The GPU grows it in the vertex shader (no rebuild when zooming), the
  browser by a CSS scale; the hit test meets it where it is drawn.
- **The screen's density followed.** A media query on the current ratio tells the renderer when
  it changes; the canvas, the grid's dots and the selection's outlines are set to the new ratio.
- **Real texts in the thumbnails.** The server writes the bricks' texts in Inter (the TTF built
  from `@fontsource/inter`, SIL Open Font Licence, `crates/applied-server/fonts/`), laid out by the
  front's rules: the same padding, wrapping, "…" and alignment. A text under 3 px in the thumbnail
  is left out (a free text and a frame's title keep their bar). A thumbnail's signature carries
  the paint's version, so every inside is painted again once.

## Technical requirements and design

- `brick-font.ts`: the atlas without mipmaps.
- `board-glyphs.ts`: the fragment shader's sampling, outline and curve; a `uZoom` uniform
  (`setGlyphsZoom`, set by `BoardTexts` each frame) and the vertex shader's growth of titles,
  whose glyphs carry the frame's corner, size and width in place of the turn (`titleTurn`).
- `text-layout.ts`: `titleGrowth`, `TITLE_MIN_PX`, `TITLE_MAX_GROWTH`; `titleBox` takes the
  growth. `hit-test.ts`: `FrameReach.scale`. `html-texts.ts`: the title's CSS scale.
- `board-renderer.ts`: `followDensity`, `setResolution`; `BoardGrid.setResolution`,
  `SelectionOverlay.setRatio`, `OverlayShapes.setRatio`.
- `crates/applied-server/src/lettering.rs`: the font, `measure`, `layout_text`, `paint_text`
  (ab_glyph). `thumbs.rs`: `Canvas::text`, `PAINT_VERSION`, the alignment read.
- No per-frame allocation: the zoom is one uniform.

## Acceptance criteria

- At 38 % and 21 % on the gallery, every letter of the notes is drawn, with no speckle.
- At 61 %, the same note drawn by the GPU and by the browser has the same place and weight.
- A frame's title at 21 % is at least 11 px high, cut at its frame's width, and selectable where
  it is drawn.
- The sharp thumbnail of "Order service" reads its bricks' texts.
- `pnpm check` passes; the server's tests cover the layout and the painting of a text.

## Out of scope

- The arrows' labels in the thumbnails.
- A turned brick's text in the thumbnails (painted upright, so left out).
- Characters outside Inter's latin subset in the thumbnails.

## Open questions

- None.

## Validation

- Looked at in the running app at 6 %, 12 %, 21 %, 38 %, 51 %, 61 % and 87 %, and the sharp
  thumbnail read directly.

## As built

- The density change could not be simulated in the Browser pane: checked by reading, not live.
