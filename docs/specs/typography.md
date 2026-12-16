# Typography: a text's family, weight and line height

- **Status:** Built (2026-12-15), see As built.
- **Depends on:** rich text (`docs/specs/rich-text.md`), HTML texts (`docs/specs/html-texts.md`),
  text sharpness (`docs/specs/text-sharpness.md`), free values (`docs/specs/free-values.md`), the
  Storage of `docs/specs/figma-like-pocs.md` (`font`, `lineHeight`). Wave 2.
- **Place in the plan:** item 3 of the user's list, 2026-12-14: "le texte (police, graisse,
  interligne)".
- **Design:** the Text section of the canvas's panels,
  https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW.

## Objective

A POC's texts look like a product's: a title in Inter 600, a quote in a serif, code in mono, a
whiteboard note in a hand, each with its line height. Everything stays bundled (no network, the
desktop app works offline) and measured the same on the front and on the server.

## Use cases

1. **A title:** a person sets a text to Inter, Semibold (600), 24, line height 120 %. The text and
   its box follow; its HTML and its GPU drawing match at the switch.
2. **A hand note:** a sticky note in Caveat 400 at 18.
3. **Bold in a semibold text:** a line marked bold in an Inter 600 text is drawn in 700.
4. **Zoomed out:** a page of 2 000 texts in four families stays fluid and sharp.

## Key functionality

1. **Families** (bundled, OFL): Inter, Source Serif 4, JetBrains Mono, Caveat. A brick's `font`
   family; 0 is Inter.
2. **Weights:** 400, 500, 600, 700 for each family that has them (Caveat 400 and 700 only: 500 and
   600 draw as the nearest). Italic: 400 and 700.
3. **Rich text keeps its line styles:** bold takes the next weight up from the text's (400 → 700,
   500 → 700, 600 → 700, 700 → 700); mono takes JetBrains Mono at the text's weight; italic the
   italic of the family (Caveat has none: it stays upright).
4. **Line height:** a percent of the size, 100 to 200, or Auto (0: today's 20/14, about 143 %). A
   box that follows its text grows or shrinks with it.
5. **Arrow labels** take a line height; their family stays Inter in this step.
6. **Frame titles** take a family and a weight, one line, so no line height.

## Technical requirements and design

- **Faces:** a face becomes family (2 bits) × weight (2 bits) × italic (1 bit), 32 indexes, of which
  about 22 exist. `text-faces.ts` and `lettering.rs` share one table of faces, a fixture in
  `packages/contracts/fixtures/faces.json`; a missing face falls back to the nearest weight.
- **Front fonts:** `@fontsource` packages (latin) for Source Serif 4 and Caveat; the weights 500
  and 600 of JetBrains Mono; imported in `main.tsx`.
- **The SDF atlas** (`brick-font.ts`) becomes **several pages** (a texture array or up to 4 pages of
  1024²), a page filled per face as faces are used, the least recently used page emptied when all
  are full; glyphs keyed by face and character as today. `TEXT_GAMMA` checked again per family.
- **HTML texts:** a plain text sets its `font` (family and weight) as rich rows do; the text editor's
  textarea takes the brick's font and line height instead of `Inter`.
- **Layout:** `LINE_HEIGHT_RATIO` stays the default; `layoutText`, `fitBox`, `textHeight`,
  `titleBox`, the rich rows and `creation.ts` take the brick's ratio. `TITLE_REACH` uses the largest
  ratio. The live layer's glyph cache and `HtmlTexts`' keys include the font and line height.
- **Server:** the TTFs of every face in `crates/applied-server/fonts/` (from the same WOFFs by
  `scripts/woff-to-ttf.mjs`, with their licences); `LETTERINGS` per face; `layout_text`,
  `layout_rich`, `rich_line_size`, `agents::fit_box` and `diagrams.rs` take the face and the ratio
  (the copy of the ratio in `diagrams.rs` goes); `thumbs.rs`' `PAINT_VERSION` bumped. About 1.3 MB
  more in the server's binary.
- **Inspector:** the Text section of `ui/inspector/sections.tsx` gains the family menu (each name
  drawn in its own font), the weight menu (Regular, Medium, Semibold, Bold) and the line height
  field (Auto, or a %).

## Acceptance criteria

1. Every text made before is drawn and sized exactly as before.
2. Each family and weight is drawn the same in HTML and on the GPU at the switch (a screenshot test
   per family), and measured the same on the server (fixtures of widths).
3. The bench's texts scenarios stay within their baseline; a page of the four families zoomed out
   keeps its frame time.

## Out of scope

- Fonts of the person's computer or from the web, letter spacing, a per-span family or weight
  (rich text stays per line), text on a path.

## Open questions

1. Are these four families the right ones? Caveat gives the whiteboard a hand; another display font
   (Space Grotesk) could replace the serif.

## Validation

- `pnpm check`, `pnpm check:full`, `pnpm bench:quick -- -g text`.
- In the running app: one text per family and weight, zoomed from 10 % to 400 %, at the HTML switch.

## As built

- **The faces** are five bits: a brick's `font` as it is stored (family in bits 0-1, weight in bits
  2-3), and the italic above it. 20 of the 32 have a font file, the others are drawn by the nearest
  weight (Caveat's 500 by its 400, its 600 by its 700). An italic text
  in 500 is therefore drawn in 400 italic, in 600 in 700 italic. `text-faces.ts` and `lettering.rs`
  are both tested against `fixtures/faces.json`, written by `packages/contracts/scripts/faces.mjs`,
  which reads the fonts' tables itself, so neither side is checked against its own answer.
- **The atlas** is a texture array of 4 pages of 1024² (`glyph-atlas.ts`), filled by
  `glyph-pages.ts`, which knows nothing of PixiJS. A glyph carries its page in its texture
  coordinate, so a glyph's size on the GPU is unchanged. The rows that changed are sent once a frame,
  and nothing when none did. A page is emptied only when the last two frames drew nothing from it;
  the texts written from it are then written again when they are next drawn.
- **The faces' loading** (`face-loads.ts`, 2026-12-16): Inter 400 first, then the faces the texts in
  view are in, then the others. A text is drawn once its own faces are there, where it waited for all
  20; one whose face is on its way is left out, then added to its cell without the others being
  written again. The widths bricks are sized by, which are saved, are given only once every face is
  loaded, as before, so no fallback font is ever measured.
- **The atlas's limit:** the four pages hold some 2 400 glyphs (accented ones, the tallest,
  measured). A screen that asks the GPU for more at once (a character in two faces counts twice)
  leaves the last ones blank until a page is free, as the one page there was did. Every letter, figure and French accent in the 20 faces is 1 800.
- **A line's baseline:** Inter and JetBrains Mono keep the capitals' centring they had, so no older
  text moves. Source Serif 4 and Caveat are centred on their ascent less their descent, which is
  where the browser puts them; the capitals' rule would have put them visibly off at the switch.
- **A frame's title** takes a family and a weight and no line height, as Key functionality 6 says.
  `TITLE_REACH` therefore keeps the default ratio, where the design above said the largest.
- **A box and its line height:** a free text hugs its text again. A box not sized by hand grows
  when the text needs it, and shrinks only if it was exactly as tall as its text needed, never below
  the height a click gives.
- **The inspector:** the family menu (each name in its font), the weight menu (Caveat's lists
  Regular and Bold alone) and the line height beside the text's colour, with "Auto" in its presets.
  A frame's Title section has the first two.
- **Arrow labels:** `layoutLabel` takes an optional line height; the arrows' own step applies it.
- **Not done:** the `@fontsource/caveat` package does hold a 500 and a 600; they are left out, as
  the spec says. The thumbnails' `PAINT_VERSION` is 4, so each is painted again once.
- **Older texts, checked:** 40 texts (every size, alignment and colour, rich ones, ellipses and
  diamonds) at 6 zooms, by the GPU and in HTML, against the front of the commit before: not one pixel
  differs. Frames' titles and arrows' labels were not among them; the tests cover those.
- **The switch, measured** at 62 % over the 24 pairs of family and style: the edges are within 1 px,
  the height within 0.8 px. The GPU's ink is darker than the browser's, as it already was, the more
  so the thinner the strokes: small glyphs are drawn a tenth of a pixel wider, for thin stems to show.
- **The thin faces' ink:** Caveat, and Source Serif 4 in 400, 500 and italic, were well past Inter's
  gap. Their distance fields are made with the outline a little inside its own (`thinningOf`: 0.12
  and 0.08 pixel of the atlas), so the shader, the instances and `TEXT_GAMMA` are unchanged. Inter and
  JetBrains Mono are not touched: pixel for pixel the same. The GPU's ink over the browser's, for 4
  sizes at 62, 80 and 100 % (7 to 24 px on the screen):

  | Face                      | Before     | After      |
  | ------------------------- | ---------- | ---------- |
  | Inter 400, 700            | 4 to 21 %  | the same   |
  | JetBrains Mono 400        | 9 to 21 %  | the same   |
  | Source Serif 4 400        | 8 to 23 %  | 1 to 15 %  |
  | Source Serif 4 500        | 8 to 23 %  | 2 to 17 %  |
  | Source Serif 4 400 italic | 10 to 25 % | 1 to 17 %  |
  | Source Serif 4 600, 700   | 4 to 16 %  | the same   |
  | Caveat 400                | 14 to 32 % | -4 to 16 % |
  | Caveat 700                | 10 to 24 % | -1 to 13 % |

  Thinner still would draw them lighter than the browser from 24 px up.
  These are one text's figures; another varies by a few points (the most seen for Caveat is 21 %, as
  for Inter). `board-typography.spec.ts` holds Source Serif 4 within 20 %, the others within 24 %.

- **Bench:** the texts' scenarios level with `dev` on the same PC, see the plan's As built (`figma-like-pocs.md`, Wave 2). A
  page of the four families zoomed out has no scenario: that part of criterion 3 is open.
