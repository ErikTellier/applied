# Rich text: a style per line, stored as small Markdown

- **Status:** Built
- **Depends on:**
  - text editing and its layout (`docs/specs/text-editing.md`, `docs/specs/free-text.md`, done):
    one size and one alignment per brick, laid out by `text-layout.ts` and its Rust port;
  - texts drawn on the GPU and in HTML (`docs/specs/text-sharpness.md`, `docs/specs/html-texts.md`,
    done);
  - portal thumbnails (`docs/specs/portals.md`, done): their texts laid out by the server.
- **Place in the plan:** the last of the five diagram mechanisms validated on 2026-12-11
  (container layout; free anchors; automatic layout; shape settings; **rich text**), chosen after
  their POCs: https://claude.ai/artifact/H8qiTnJL9sEHYCSnjW9Agk, artboard "5 · Texte riche". It is
  also item 7 of the diagram roadmap of 2026-12-09.
- **Design:** the POC's artboard is the render proposal: a UML class in one brick, its name as a
  title line, dividers, its fields in mono, a method in italic, a bullet note, and the Markdown it
  is stored as.

## Objective

A UML class, an ER entity, a C4 card, a structured note, a legend: one box whose lines are not all
alike. A title, a line under it, then fields in a fixed-width font. Today a brick's text has one
size and one weight, so the gallery writes "id · name · email" on one line, and a class takes a
frame and five bricks.

This step gives each **line** of a brick's text its own style: **title**, **bold**, **italic**,
**mono**, **bullet**, and a **divider** line. The text is stored as it is today, a string, written
in a small Markdown that stays readable anywhere the text goes (the clipboard, the API, an export).

## Use cases

1. **A person draws a UML class:** in one box they type "Order", a divider, three fields and two
   methods. They make the first line a title (Ctrl+Alt+1), the fields mono (Ctrl+E) and one method
   italic (Ctrl+I). The box reads as a class.
2. **A person writes a structured note:** a bold first line, then three bullets (typing "- " at the
   start of a line makes it a bullet).
3. **A person adds a divider:** they type "---" alone on a line. It is drawn as a line across the
   box.
4. **A person copies a card's text** into a document: it pastes as Markdown, its title as a heading
   and its bullets as a list.
5. **A person zooms out:** the lines keep their styles in the HTML mode and on the GPU, and a
   portal's thumbnail shows them.

## Key functionality

1. **The styles, per line:**
   - **Title:** bold, one size up from the brick's text size (M → L, L → XL, XL → H3…), centred.
   - **Bold**, **italic**, **mono** (JetBrains Mono): may be combined (bold italic mono).
   - **Bullet:** a "•" and a hanging indent; wrapped lines align under the text.
   - **Divider:** a line alone that is drawn as a 1.5-unit rule across the text box, in the text's
     colour, half a line tall.
2. **The stored form**, a small Markdown, one line at a time:
   - `# ` before a line makes it a title, `- ` a bullet, `---` alone a divider;
   - a whole line wrapped in `**…**`, `_…_` or `` `…` `` is bold, italic or mono, nested in that
     order (`**_`code`_**`);
   - nothing else is read: an asterisk inside a line is an asterisk.
3. **Which texts are rich.** A brick's text is read as Markdown only when the brick is marked
   **rich**. It becomes rich when a style is first applied to it (a key, the inspector, or typing
   "- ", "# " or "---" at a line's start). A text written before keeps its look: "- 3 items" stays
   as typed. Frames' titles, arrows' labels and free texts are rich too when marked; a frame's
   title has one line.
4. **Editing.** The editor shows the line's markers as typed (`# Order`), dimmed, and the line in
   its style. Keys on the lines the caret or the selection covers:
   - Ctrl+B bold, Ctrl+I italic, Ctrl+E mono;
   - Ctrl+Alt+1 title, Ctrl+Shift+8 bullet;
   - Enter after a bullet starts a bullet; Enter on an empty bullet ends the list.
5. **The inspector.** With a brick selected (not editing), a Lines row (Title, Bold, Italic, Mono,
   Bullet) applies to every line. While editing, it applies to the lines under the caret, and shows
   their state.
6. **Layout.** Lines are laid out one after another, each at its own size and line height, and the
   brick grows with its text as today. The text box's alignment applies to every line but titles,
   which are centred.
7. **Everywhere a text is drawn.** The GPU texts, the HTML texts, the editor, the server's portal
   thumbnails. The preview tiles draw texts as bars, a title's bar thicker.
8. **The clipboard.** Copying text from a brick gives its Markdown as plain text. Pasting Markdown
   into a rich brick's editor keeps its markers.
9. **The gallery.** The class diagram's classes and the C4 cards become one rich brick each; the
   "Later" comment on tagged notes goes.

## Technical requirements and design

### Data and API

- **`brick.rich`**, 0 or 1, in `brick` and `brick_change` (migration
  `20261231000000_rich_text.sql`), and a field of create and update. The text itself is unchanged:
  `MAX_TEXT_LENGTH` (500 code points) counts its markers.
- **The chunk:** the style byte's bit 3, written 0 since format 7, carries `rich` (format 17, with
  the looks of `docs/specs/shape-settings.md`; whichever is built first takes the version).
- **`rich-text.ts` / `rich_text.rs`** in the contracts: `parseLines(text) → lines {kind, bold,
italic, mono, text}` and `writeLines(lines) → text`, pure, written once per language, checked by
  shared fixtures (`packages/contracts/fixtures/rich-text.json`).

### Front

- **Fonts:** Inter Bold, Inter Italic, Inter Bold Italic and JetBrains Mono (SIL OFL, from
  `@fontsource`), loaded with Inter. The GPU glyph atlas (`brick-font.ts`) keys glyphs by face and
  character; a face is added to the atlas when a text first uses it.
- **`text-layout.ts`:** `layoutText` takes the parsed lines and gives each line its face, size,
  line height and indent; dividers are lines with no glyphs. `fitBox`, `textHeight` and the
  editor's sizing use it. A plain text takes today's path.
- **`html-texts.ts`:** a line's `div` gets its face and size.
- **`text-editor.ts`:** the textarea stays (its text is the Markdown); a layer under it draws the
  lines' styles and dims the markers, laid out by the same `layoutText`. The keys of item 4.
- **Inspector:** the Lines row in the Text section.

### Server

- **`lettering.rs`:** the same per-line layout with the four faces (TTF in
  `crates/applied-server/fonts/`), for the thumbnails; the preview's bars follow the lines.

### Performance

- A plain text costs a single test (`rich` is 0). A rich text is parsed once when laid out, and the
  layouts are cached as today.
- The glyph atlas holds up to five faces; its size is checked against the GPU's limit, and a face
  never used is never rasterised.
- The bench's text scenarios run against their baseline with the gallery's rich bricks on screen.

## Tests and benchmark

- **Unit (contracts, both languages):** `parseLines` and `writeLines` over the shared fixtures
  (each style, nesting, a lone asterisk, a divider, a bullet, a plain text read whole) and their
  round trip.
- **Unit (web):** the layout of mixed lines (heights, indents, dividers, titles centred); the keys
  of item 4 on one line and on a selection of lines; becoming rich; the inspector's row.
- **Integration (server):** `rich` stored and baked; a thumbnail's rich lines.
- **E2E** (`board-rich-text.spec.ts`): a class typed with a title, a divider and mono fields
  (saved text and `rich`, reload); "- " making a bullet; Ctrl+B on a line; copy to the clipboard as
  Markdown; undo.
- **Bench:** the text scenarios against their baseline.

## Acceptance criteria

1. Each line of a brick's text can be a title, bold, italic, mono, a bullet or a divider, by key,
   by typing its marker or from the inspector.
2. The styles are drawn alike in the editor, on the GPU, in HTML and in portal thumbnails.
3. The text is stored as Markdown, a text written before this step keeps its look, and the
   clipboard carries the Markdown.
4. Each change is one undo step, saved and read back after a reload.
5. The gallery's classes and cards are one rich brick each.
6. `pnpm check:full` passes, and the bench passes against its baseline.

## Out of scope

- Styles on part of a line (a bold word), links, colours per line, headings of several levels,
  numbered lists, tables in a text.
- A WYSIWYG editor that hides the markers.
- Anchoring an arrow to a line of a text (a row of a container layout does it).

## Open questions

1. **Styles apply to whole lines**, as in the POC, rather than to any span. Each line then has one
   face, which keeps the layout, the GPU text and the Rust port simple. Spans can come later in the
   same Markdown.
2. **The stored form is Markdown in the text**, not a separate list of styles: the text stays
   readable in the API, the clipboard and an export, and the 500-point limit counts the markers.
3. **A text is read as Markdown only once marked rich**, so the texts written so far keep their
   look.
4. **The editor shows the markers**, dimmed, rather than hiding them: the textarea stays, with
   its IME, spellcheck and undo.
5. **A title is one size up and centred**, rather than a size chosen per line.

## Validation

Approved by the user on 2026-12-11 ("Approve all four", with the other three remaining diagram
mechanisms), with the choices of the open questions as proposed.

## As built

- **The editor shows the markers dimmed, not the lines' styles.** A textarea draws every line in
  one font, so a layer drawn in its place in that same font could not take a line's size or face
  without its caret falling out of step. The layer under the field (`.brick-text-mirror`) draws
  the same text with its markers at 40 % opacity, the field's own letters transparent over it and
  its selection translucent; the lines take their style once the text is closed. The caret, the
  selection, the input methods and the undo stay the browser's: the keys replace the text through
  `insertText`, which the field's undo takes back.
- **Arrows' labels are not rich.** The `rich` flag is a brick's field; a label stays plain.
- **A frame's rich title** is its first line, in its kind's size and face, kept on the left; a
  divider as a title draws nothing.
- **The chunk** carries `rich` in the style byte's bit 3, with no new version. Before format 7
  that bit was the text size's low bit, so the decoders clear it for those chunks. The encoders
  refuse a rich flag on a stroke, an image or an icon.
- **The editor's keys** read Ctrl+Alt+1 and Ctrl+Shift+8 by the keys' place (`Digit1`,
  `Digit8`), so a layout whose digits need Shift still has them. Becoming rich by typing counts
  only a marker newly typed: a text that already held "- 3 items" stays plain when edited.
- **The Lines row** shows a style pressed when every line has it; while a text is written it
  follows the caret (`selectionchange`) and its buttons leave the field open.
- **Fonts:** the front loads Inter 400/700 upright and italic and JetBrains Mono from
  `@fontsource` (5.3.1, latin); the server's TTFs are made from the same WOFF files by
  `scripts/woff-to-ttf.mjs`.
- **Preview tiles:** a rich free text that is not turned is painted as one bar a line (a title's
  thicker, a divider thin and across); the preview queries now read each brick's alignment too.
- **The gallery:** the data model's eight tables are one rich brick each (title, divider, fields
  in mono, a few methods), their links landing on their key lines; the nine C4 cards of the system
  levels are rich bricks (title, kind and technology in italic, description). The "Later" comment
  on tagged notes is gone.
- **Bench:** the text scenarios run against their baseline unchanged (typing a character a frame
  5.6 ms median, 0.2 % dropped; HTML texts panned, zoomed and dragged 5.6 ms; GPU 115.9 MB).
