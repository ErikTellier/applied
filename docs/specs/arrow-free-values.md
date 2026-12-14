# Arrows' free values: any width, dotted, any label size

- **Status:** Approved (2026-12-14), with the proposed answers to the open questions.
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
