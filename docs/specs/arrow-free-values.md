# Arrows' free values: any width, dotted, any label size

- **Status:** Built (2026-12-15), on `feature/arrow-free-values`; the bench not run yet. See As built.
- **Depends on:** the Storage of `docs/specs/figma-like-pocs.md` (the arrow's `width`, `textPx`,
  `lineHeight`, `dashed` 2), the inspector's rework (`docs/specs/inspector-figma.md`, its
  `ui/inspector/arrow.tsx`). Wave 2.
- **Place in the plan:** "il va falloir rework l'inspector des flèches car il n'est pas à jour"
  (2026-12-14): a brick's values became free, an arrow's did not.
- **Design:** the canvas's Arrow panel, https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW.

## Objective

An arrow takes the same free values as a brick: any width, any colour with its opacity, solid,
dashed or dotted, and any label size, so that a POC's connectors match its boxes.

## Use cases

1. **A fine connector:** an agent or a person sets a line's width to 1. It is drawn 1 unit wide, its
   heads scaled with it.
2. **Dotted:** a person picks the dotted icon. The arrow is drawn in round dots.
3. **A see-through line:** a colour of `#1D212866` draws the line and its heads at 40 %.
4. **A small label:** the label's size set to 10 draws it at 10 units.

## Key functionality

1. **Width:** a field from 0.5 to 12 units in half units, presets Thin (today's 1.5) and Thick
   (today's 3) behind its chevron. An arrow with `width` 0 is drawn as today from Thin or Thick.
2. **Heads follow the width:** a head's size grows with the width as it grows from Thin to Thick
   today, never smaller than Thin's heads.
3. **Style:** solid, dashed or dotted (`dashed` 0, 1, 2); dots are round, spaced twice the width.
4. **Colour and opacity:** the colour row; its alpha draws the line, the heads and the label's text
   at that opacity (one alpha for all three).
5. **Label size:** a field from 8 to 128 (as a brick's text), presets S, M, L, XL; the label's line
   height follows `lineHeight` (`typography.md`).
6. **Hit testing** grows with the width (a line of 12 is picked on its whole width).

## Technical requirements and design

- Front: `board/board-arrows.ts` (or the arrows' renderer and shader), `arrow-geometry` for heads,
  `arrow-labels.ts`, `hit-test.ts`; `board/inspector-edits.ts`' arrow edits (`arrowWidth` free,
  `arrowDashed` 0 to 2, `arrowTextPx`); `ui/inspector/arrow.tsx`.
- Server painters: `thumbs.rs` and `raster.rs` draw the width and the dots where they draw arrows.
- No new storage: the Storage carries it.

## Acceptance criteria

1. An arrow made before is drawn exactly as before.
2. Width 0.5 to 12, dotted, an alpha and a label of 8 to 128 are drawn as set, in the board, its
   preview and the page thumbnails.
3. The bench's arrows scenario stays within its baseline.

## Out of scope

- Several strokes on one arrow, gradients, an arrow's own shadow.

## Open questions

None.

## Validation

- `pnpm check`, `pnpm check:full`, `pnpm bench:quick -- -g arrow`.
- The gallery's "Links and routes" panel looked at, at 100 % and zoomed out.

## As built

- **Width:** the stored `lineWidth` (half units); typing 1.5 or 3 stores Thin or Thick and no own
  width, any other value stores its half units beside the preset nearest to it. The field no longer
  snaps.
- **Heads' scale:** up to Thick, `1 + (width - 1.5) / 6`, never under 1, as before; past it,
  `1.25 + (width - 3) × 0.35`: 1.6 at 4, 3 at 8, 4.4 at 12. At the first pace an open triangle closed
  at 12, its outline taking its inside from both sides; now an open head's inside is always
  wider than its line. Every head has this scale, so that a hollow head is as large as its
  filled one. Where the line stops, the see-through head's cut, the label's room and the head's quad
  all read it.
- **Dots** are round, as wide as the line. Their period is twice the width, fitted to the line's
  length (by half a period over the whole line at most) so that a whole dot starts it and a whole
  dot ends it. A label cuts the line between two dots; a dot that meets a corner goes around it. The
  line stops a dot's width before a head it does not run under. Under about 3 px a period the dots
  blend into their mean, as the dashes do. The inspector sends `dashed` and `dotted` together.
- **Dashes** keep the bricks' fixed pattern (8 on, 6 off) at every width, so that an arrow matches a
  box's dashed border.
- **Opacity:** the line, heads and label already took the colour's alpha, but a head was blended
  over the end of its line, darker there. The shader now leaves out of a see-through head what the
  line under it drew. A see-through arrow made before therefore loses that darker spot; every opaque
  arrow is drawn as before. Where the route turns within a head's length (a wide line on a short
  first segment), the two still overlap.
- **Label:** its size is any of 8 to 128 (`arrowTextPx` in the inspector's edits). A label over XL
  wraps where XL does, its room growing with its size: at a fixed 200 units, a size of 128 cut every
  word with "…". Its line height is applied in `arrows.ts` (`labelLineRatio`,
  `arrowLabelLayout`), on top of the shared `layoutLabel`, which is unchanged.
- **Readable sizes:** which labels are drawn at a zoom is one number, the smallest size drawn
  (`smallestLabel`), in place of a bit a preset. Only the arrows whose label starts or stops being
  drawn are written again.
- **Hit test:** the distance is measured from the line's edge, not its middle, so every arrow is
  picked on its whole width at any zoom; a Thin line gains 0.75 unit of reach. Dragging an arrow's
  end onto a line reads the same distance. Past Thick, an arrow is also picked on its heads, each
  taken as its box; up to it, the pointer's reach around the line covers them, as before.
- **No label colour row:** the design shows one, but an arrow has a single colour (Key functionality
  4), set in Stroke.
- **The preview** holds no arrow: zoomed out, the board draws the arrows' own mesh, so it shows every
  value. `raster.rs` paints no arrow and is unchanged.
- **Page thumbnails** (`thumbs.rs`) paint an arrow as a line 1.5 px thick, without its heads nor its
  label. An arrow with values of its own now shows its width (never thinner there than the others,
  but for a line finer than Thin), its dots, its opacity and, where it can be read, a label of its
  own size or line height, the line cut around it. Labels of the presets, dashes and heads are still
  left out, so that a board of before keeps its thumbnails. A stored thumbnail is painted again only
  when something of its page changes.
- **The GPU instance** keeps its 14 floats: the dots' period takes `aKind.w` of the line's pieces, and
  a head's unused point holds what its see-through drawing needs.
- **Checked against before:** four pages of the gallery ("Shapes and links", with its Links and
  routes, "Web platform architecture", "Data model" and "Order lifecycle") are the same to the pixel
  with the front of before and with this one.
- **Bench:** not run yet; `-g arrows`, `-g free-anchors`, `-g quick-connect` and `-g interface-shell`
  (zooming) are the scenarios to run.
