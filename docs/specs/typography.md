# Typography: a text's family, weight and line height

- **Status:** Approved (2026-12-14), with the proposed answers to the open questions.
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
