# Figma-like POCs: the plan, and the storage they share

- **Status:** Approved (2026-12-14), with the proposed answers to the open questions.
- **Depends on:** free values (`docs/specs/free-values.md`, done), the inspector element by element
  (`docs/specs/inspector-per-element.md`, done), the agents' MCP server (`docs/specs/mcp.md`,
  done).
- **Place in the plan:** asked on 2026-12-14: "écris la spec pour tous les inspecteurs + tout ça"
  (the inspector of every element and of the page, with W / H / X / Y; free gap and padding with
  hug and fill; the text's family, weight and line height; a shadow and an image as a fill; then
  the MCP), "et à la fin on lance le plus possible en parallèle".
- **Design:** the canvas "Inspector, element by element (Figma-like)",
  https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW (ten panels, one per element and the page).

## Objective

applied stays a whiteboard. Pushed far enough, it lets an **agent** make a visual proof of concept
on it (a screen, a card, a flow) through the MCP, and a person check and touch it up in an
inspector shaped like Figma's. The user's words: "les humains ne se feront jamais chier pour ça,
mais l'IA pour en jouer grâce au MCP".

This document is the plan of the seven specs that make it, and the one piece of work they all
need first: the new values' storage, written once so the pieces built in parallel never touch the
same files.

## The specs

| #   | Spec                       | What it gives                                                             |
| --- | -------------------------- | ------------------------------------------------------------------------- |
| 0   | this one, "Storage"        | the new columns, chunk v21, the changes' fields, in both languages        |
| 1   | `inspector-figma.md`       | every element's inspector redrawn, W / H / X / Y, the page inspector      |
| 2   | `arrow-free-values.md`     | an arrow's free width, dotted style, free label size and opacity          |
| 3   | `frame-sizing.md`          | free gap and padding, hug and fill on frames and their children           |
| 4   | `typography.md`            | a text's family, weight and line height                                   |
| 5   | `shadow-and-image-fill.md` | a drop shadow on any box, a picture as a box's fill                       |
| 6   | `page-settings.md`         | a page's background, grid, snap, colours and text styles                  |
| 7   | `mcp-visual-settings.md`   | every value above in `edit_whiteboard`, `draw_diagram`, `read_whiteboard` |

## Use cases

1. **An agent's POC:** in Claude Code, a person asks "maquette l'écran de paiement dans applied".
   The agent sets the page's colours and text styles, draws a frame in a column with a gap of 12
   and a padding of 20, cards with a 1 px border, 12 corners and a soft shadow, titles in Inter
   600 at 20, a product picture as a card's fill. The person opens the page and sees a believable
   screen, on the whiteboard, next to the flow that explains it.
2. **A touch-up:** the person selects a card, reads W 320 H 180 in the inspector, types 340, and
   the card and its layout follow.

## Key functionality

1. **Order of the work (the waves).**
   - **Wave 1, two sessions at once:** the Storage (this spec, below) and the inspector's rework
     (`inspector-figma.md`), which redraws today's values only and splits `inspector.tsx` into one
     file per element.
   - **Wave 2, five sessions at once,** once wave 1 is merged into `dev`: arrows, frame sizing,
     typography, shadow and image fill, page settings. Each owns its renderer files, its server
     painter and its own inspector file.
   - **Wave 3:** the MCP, which writes every new value from the agents' side, then the gallery
     gains a "POC" panel drawn with them.
2. **Storage, written once (wave 1).** Every new value a brick or an arrow takes is stored now,
   checked in both languages and carried by the chunk, even though wave 2 draws it:

   | Value                         | Where                  | Type and range                                                                                                                                   |
   | ----------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
   | `font`                        | brick                  | u8: family bits 0-1 (0 Inter, 1 Source Serif 4, 2 JetBrains Mono, 3 Caveat), weight bits 2-3 (400, 500, 600, 700), bits 4-7 free; 0 is Inter 400 |
   | `lineHeight`                  | brick, arrow           | u8: 0 the default (20/14), else a percent of the size, 100 to 200                                                                                |
   | `shadow`                      | brick                  | u32: x offset i8, y offset i8 (units, −64 to 63), blur u8 (0 to 64), colour u8 (a paint id, alpha in the colour); 0 is none                      |
   | `sizing`                      | brick                  | u8: width bits 0-1, height bits 2-3, each 0 fixed, 1 hug, 2 fill                                                                                 |
   | `imageFit`                    | brick                  | u8: 0 cover, 1 contain; only with an image on a box                                                                                              |
   | `image` on a box              | brick (today's column) | a hash, now allowed on rectangles, ellipses and the figures, not only on a picture                                                               |
   | layout's free gap and padding | brick's `layout`       | bit 31 set: gap in bits 15-22 and padding in 23-30, in units (0 to 255)                                                                          |
   | `width` (stroke)              | arrow                  | u8, half units, 1 to 24 (0.5 to 12); 0 keeps Thin or Thick                                                                                       |
   | `dashed` 2 (dotted)           | brick, arrow           | today's column, its CHECK widened to 0 to 2                                                                                                      |
   | `textPx`                      | arrow                  | u8, 0 or 8 to 128, as a brick's                                                                                                                  |
   | `opacity`                     | arrow                  | through its colour's alpha, as a brick's (no column)                                                                                             |
   - One migration adds the columns to `brick`, `brick_change`, `arrow` and `arrow_change`, with
     their CHECKs; `dashed`'s CHECK is widened by a rebuild of the tables, as
     `free_colours.sql` did.
   - The chunk goes to **version 21**: one sparse section `extras` (count, indexes, then per brick
     `font` u8, `lineHeight` u8, `sizing` u8, `imageFit` u8, `shadow` u32), written only for the
     bricks where one is not 0; the image index column now applies to any shape. Version 20 is
     still read.
   - The arrows' records gain `width`, `textPx` and `lineHeight` (`ARROW_BYTES` grows, the arrow
     format's version with it).
   - `BrickFields`, `BrickPatch`, `brickRule` / `brick_rule`, the history's `FIELDS`, the
     live layer's `bakedFields`, the store, `rebake.rs`, the clipboard and the shared fixtures
     carry them. The look stays as it is.
   - The GPU instance of a brick grows from **28 to 32 bytes**: bytes 28-31 hold the shadow.
     Nothing else goes on the GPU: the font and the line height change the glyphs' layout, built
     on the CPU, and the sizing only the layout's placement.

3. **No drawing in wave 1.** A value stored by the Storage is drawn by its wave-2 spec. Until then
   the inspector does not offer it, and the API refuses nothing that the checks allow.

## Technical requirements and design

- Files of the Storage (no other session touches them in wave 1): `packages/contracts/src/`
  (`board.brick.ts`, `board.change.ts`, `board.chunk.ts`, `board.arrow.ts`, `board.layout.ts`'s
  pack and unpack only), `crates/applied-contracts/src/` (the same), `packages/contracts/scripts/`
  and `fixtures/`, `crates/applied-server/migrations/`, `db.rs`, `changes.rs`, `store.rs`,
  `rebake.rs`, `bake.rs`, `apps/web/src/board/gpu-layout.ts`, `live-layer.ts`, `history.ts`,
  `chunk-load.ts`, `clipboard*.ts`.
- The inspector's rework touches `apps/web/src/ui/` and `apps/web/src/board/inspector-*.ts`.
- Wave 2's sessions start from `dev` with both merged, and each lists its files in its spec.

## Acceptance criteria

1. A board made before opens unchanged: every brick and arrow reads 0 for every new value.
2. Each new value set through `/v1` is stored, sent in a chunk v21 and read back the same, in
   both languages (fixtures).
3. A brick of 32 instance bytes: the bench's figures stay within the baseline's tolerance at
   1 000 000 bricks (rendering, loading, selection).

## Out of scope

- Components and instances, vector paths and the pen, boolean operations, several fills on one
  box, constraints on resize, prototype links: none is needed for a POC drawn by an agent.
- Import or export of other tools' formats (the user's rule).

## Open questions

1. The four families: Inter, Source Serif 4, JetBrains Mono and Caveat (a hand, for the
   whiteboard's own look). Proposed; another set can be chosen.
2. Should a text style stay linked to the bricks that use it, so that changing it changes them,
   as in Figma? Proposed: no in this step (a style is a preset that copies its values); a link
   needs a column and is a step of its own.

## Validation

- `pnpm check`, then `pnpm check:full` before each commit; `pnpm bench:quick` after the Storage
  (the instance grows) and after the shadow.
- The gallery's POC panel, drawn by an agent through the MCP, looked at in the running app.

## As built

### The Storage (wave 1)

- **Dotted is its own field.** `dashed` stays a boolean everywhere (the page's fields, the
  inspector, the history): a dotted border or line is `dotted: true`, which sets `dashed` too, and
  is stored as the `dashed` column at 2 (`DASH_DOTTED`). A change giving `dashed` alone clears the
  dots; one giving `dotted` alone keeps the dashes. Until wave 2 draws dots, a dotted brick or
  arrow is drawn dashed: the chunk's style byte says dashed, the extras' fit byte (bit 1) says
  dotted. The inspector of wave 2 should send `dotted` with `dashed`, as the page applies a
  patch as it is and would keep its dots until the next reload.
- **An arrow's stroke width is `lineWidth`** (column `line_width`), since `width` already holds
  Thin or Thick (1-2). An arrow's `textPx` takes any 0 or 8-128: no preset is folded into it, as a
  brick's is.
- **Free layouts:** `Layout.free` (optional in TypeScript, so literals of before compile), bit 31
  of the packed value, the gap in bits 15-22 and the padding in bits 23-30, 0-255 units
  (`MAX_FREE_SPACING`). `MAX_LAYOUT_VALUE` keeps the index form's 2^15 - 1, and `FREE_LAYOUT` is
  the bit; `layoutGap` / `layoutPadding` (`layout_gap` / `layout_padding`) read either form, and
  `placeChildren` and `arrangeGraph` use them.
- **Rules:** an image fit other than cover only on a rectangle or an ellipse; a hash on a
  rectangle or an ellipse (a picture filling it), still none on the other shapes. The chunk lists
  an image index for any shape holding a hash.
- **Chunk v21:** after the sizes, the extras: their count (u32), their indexes (u32), then four u8
  columns (font, line height, sizing, fit: bit 0 the image's fit, bit 1 dotted), then the shadows
  (u32): 12 bytes a listed brick, ending on a multiple of 4. A brick is listed when any of them is
  not 0 or it is dotted. Version 20 is still read, every value 0.
- **Arrows v11:** after the colours, four u8 columns of one byte an arrow (line width, label
  size, line height, lines: bit 0 dotted). `ARROW_BYTES` keeps meaning the fixed part before the
  texts; `POC_ARROW_BYTES` (4) is the new part's. The decoder sets the new optional fields only
  when they are not 0, so an arrow of before reads equal to what it was.
- **Migration** `20270114000000_pocs_storage.sql`: `brick` and `arrow` rebuilt (the dashed CHECK
  widened to 0-2, the new columns with their CHECKs), their rows, ids and indexes kept;
  `brick_change` and `arrow_change` get the new columns, NOT NULL DEFAULT 0.
- **The page:** a GPU instance is 32 bytes, the shadow in bytes 28-31 from the chunk's extras or
  the live brick (`SHADOW_OFFSET`, `shadowAt`), read by no shader yet. A loaded chunk keeps its
  extras (`extraFieldsAt`), so a baked brick's fields carry its values into an edit, the history
  undoes them as any field (bricks and arrows, their absent values 0), and the clipboard carries
  them through `parseFields`. The agents' journal writes them back with a brick it recreates.
- **Bench (`pnpm bench:quick`, 2026-12-15):** a first run, on a machine loaded by another
  application, doubled every figure (the server's own times too) and was set aside. Run again
  with that load lower: 26 passed, 2 failed. The live bake of a chunk took 722 ms against the
  spec's 500 ms, as the baseline does (697 ms, within its tolerance): not this change. The
  frame drag's p95 was 11.1 ms against 5.7 ms, and passed twice when run alone (`-g frames.md`),
  its dropped share 0.002 against 0.004. Better than the baseline: a cold open's preview 124.7 ms
  (147.2), a paste 19.8 ms (28.8), a layout's sibling 10 ms (19). The baseline is not updated.

### Wave 2 (2026-12-15)

- **Built and merged into `dev`:** arrows, frame sizing, typography, shadow and image fill, page
  settings, each with its own "As built". Wave 3 is `mcp-visual-settings.md`, built 2026-12-16.
- **The bench, on a laptop** (Core Ultra 7 255U, 60 Hz), where `baseline.json` does not apply as it was
  measured on another machine: `pnpm bench:quick` on `dev` before the wave and on each branch, then
  the figures that stood out played again in turn with `dev`, three rounds.
  - 1 000 000 bricks: 60 frames a second on every branch, as `dev`, in full view, with 10 000 on screen
    and around 100 %. A cold open in 552 to 636 ms on the three branches played in
    turn, `dev` 576 to 595 ms.
  - 100 000 arrows around 100 %: the PC goes from a fast mode (about 1 % of frames dropped) to a slow
    one (43 to 50 %) for a reason not found, `dev` as the branches. Level in the fast mode.
  - A layout's child drawn in 17 to 21 ms (`dev` 19 to 20), a paste in 20 to 25 ms (`dev` 18 to 21).
  - The merged result, benched on 2026-12-16 (`docs/bench/2026-12-16.md`), then its openings played
    in turn with `dev` before the wave, three rounds: 60 frames a second at 1 000 000 bricks in every
    scenario but the 100 000 arrows one; opening 1 000 000 in 562 to 938 ms (`dev` before: 756 to
    793 ms), 10 000 in 158 to 171 ms (145 to 154 ms). A chunk's bake goes from a fast mode (679 to
    802 ms) to a slow one (1.7 to 1.9 s) on both, as the arrows do.
  - **1.8 MB more transferred at 1 000 000:** the preview, seen through since the pages have a
    background (`page-settings.md`), compresses less (5 987 KB, 4 286 KB before). It is past the
    baseline's tolerance for bytes (5 %). `baseline.json` is not updated.
- **Shadows and picture fills** have their scenario (`pnpm bench -- -g shadow-and-image`): 100 000
  shadows and 130 000 picture fills among 1 000 000 bricks, 0.8 % of frames dropped panning, none
  zooming.
- **Not measured:** a page of the four families zoomed out: no scenario has it yet.
- **Left for later:** a text in the default ink stays dark on a dark page; `pnpm fixtures` drops the
  figures of `looks.json`; a brick pressed before its first bake may not follow the pointer.
