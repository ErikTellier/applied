# The MCP's visual settings: what a person can set, an agent can set

- **Status:** Done (2026-12-16), approved 2026-12-14 with the proposed answers to the open
  questions. See As built.
- **Depends on:** the MCP server (`docs/specs/mcp.md`), free values, and every spec of wave 2 of
  `docs/specs/figma-like-pocs.md`. Wave 3.
- **Place in the plan:** item 5 of the user's list, 2026-12-14: "puis le MCP". The aim: the POCs
  are made by agents.

## Objective

Every value of the inspector is a field of the agents' tools, named as a designer names it, so that
an agent builds a POC in a few calls and reads it back exactly.

## Use cases

1. **A card in one call:** `edit_whiteboard` adds a frame `{ layout: { mode: "column", gap: 12,
padding: 20 }, sizing: { width: "fixed", height: "hug" }, fill: "#FFFFFF", stroke: { color:
"#E5E7EB", width: 1 }, corners: 12, shadow: { y: 4, blur: 12, color: "#1D212626" } }` and its
   children with `font: { family: "Inter", weight: 600 }`, `textSize: 20`.
2. **A page's system first:** `set_page_style` sets the page's background, grid, colours and text
   styles; then texts take `style: "H1"`.
3. **Read back:** `read_whiteboard` returns every value set, so the agent can check and correct.

## Key functionality

1. **Bricks** (`edit_whiteboard`'s add and update, `draw_diagram`'s nodes): `corners`, `slant`,
   `points`, `opacity` (the fill's), `stroke: { color, width, style: solid|dashed|dotted }`,
   `angle` (degrees), `font: { family, weight }`, `lineHeight` (% or "auto"), `align`,
   `shadow: { x, y, blur, color }` or a preset name, `image` (a hash from `upload_image`) with
   `imageFit`, `sizing: { width, height }` (fixed, hug, fill), `style` (a page's text style), and
   `kind: "icon"` with `icon: "aws/lambda"`. Every field optional; today's names (`fill`, `color`,
   `dashed`, `textSize`) kept.
2. **Frames:** `layout`'s `gap` and `padding` take any units (no more snapping to the table);
   `sizing` per axis.
3. **Arrows:** `width`, `style`, `textSize`, the colour's alpha.
4. **Pages:** a tool `set_page_style` (background, grid, step, snap, colours, text styles) and its
   values in `outline` or a `read_page_style`.
5. **Pictures:** a tool `upload_image` (a local path or base64, at most the API's size) returning
   the hash; `add` with `kind: "picture"`.
6. **Read back:** `read_whiteboard` returns each value that is not its default, named as above.
7. **Errors** name the field and the range ("corners: 0 to 64").

## Technical requirements and design

- `crates/applied-server/src/agents/mcp.rs` (schemas), `agents/board.rs` (parsing into
  `BrickFields`, `read_whiteboard`'s output, `fit_box` with the font and line height),
  `agents/layout.rs`; `tests/mcp.rs` covers each field.
- The tools' descriptions stay short; a field's description gives its range.
- The gallery gains a "POC" panel, drawn through these tools by a test, so it stays a check.

## Acceptance criteria

1. Every value of the inspector can be set and read through the tools (a test per field).
2. The three use cases run against a stand and give what they say.
3. A call written for today's tools still works unchanged.

## Out of scope

- An agent's access per page, images fetched from a URL by the server.

## Open questions

None.

## Validation

- `pnpm check`, `pnpm check:full`.
- Claude Code, connected to the desktop app's MCP, asked to "make the checkout screen as a POC":
  the page looked at.

## As built

- **Where it lives.** `agents/visual.rs` (a brick's and an arrow's values, given and read back),
  `agents/page_style.rs` (`set_page_style`), `agents/pictures.rs` (`upload_image`),
  `agents/layout.rs` (frames nested in one another). 12 tools, two more than before. The tests are
  `tests/mcp_visual.rs`: each field set on an add and on an update, read back, given back as read,
  undone.
- **A frame has corners.** The first use case is a card with `corners: 12`, and frames had none.
  They are now in the look a frame already stored, in the page, the inspector, the thumbnails and
  the agents' tools. A frame without a look stays square, as drawn until now: a stored radius of 0
  and one of 8 are swapped for frames alone (`frameRadius`, `frame_radius`). No slant nor points.
- **One colour for the border and the text** (no longer: `docs/specs/stroke-colour.md` gives a
  border its own), as in the app: `stroke.color` is the brick's `color`,
  and giving both with two values is refused. A card with a grey line and dark texts is a frame
  holding free texts; the server's guidance says so. A frame's title takes its line's colour too, so
  it is pale over a pale line.
- **Removing** a value is `"none"` (`stroke`, `shadow`, `image`), as JSON's null is "not given".
- **Icons by name:** `icon: "aws/lambda"` or `"aws-lambda"`; a name unknown is refused with the
  nearest ones. The server's list (`agents/icon-names.txt`, 6 898 names) is written by the icons'
  build, and a test fails when it is stale.
- **Nested layouts in one call:** frames are laid out innermost first, then again when their frame
  resizes them, until nothing moves. The app lays the example out to the same boxes.
- **`upload_image` takes the whole path of a local file**, not a network share, or base64, 20 MB at
  most as the app's uploads. It leaves no step to undo, as nothing shows until a brick names it.
- **The page's style is one step to undo**, refused when the person changed it since, as a brick's.
- **Found by drawing the POC:** a brick that shows nothing (fill at 0 %, no border) still wrote the
  depth buffer, and hid the shadow or the moved frame under it. Its pixels are now discarded. A fill
  between 1 and 99 % can still hide what is drawn after it until the next bake.
- **The gallery's page "Visual POC"** (a dashboard and a sign-in screen, 56 bricks) is drawn when
  the gallery is seeded, by the tools themselves, from the calls in `gallery-poc.json`.
  Since 2026-12-17 the page is a whole product, "Northbound" (a website, five linked phone screens,
  an operations desk, its components and the way through it, 739 bricks), with photos painted by the code
  (`gallery_photos.rs`); the first screens are on the page "Looks" under it (`gallery-looks.json`).
- **Measured** (`docs/bench/2026-12-16.md`, 1 000 000 bricks): the dragged frame and the shadows
  played in turn with and without the shader's change, three rounds: level, median 5.6 ms, p95
  5.7 ms, 0.5 to 0.6 % dropped with it and 0.5 to 1.2 % without. A chunk's bake is past its 500 ms
  (772 ms), as on `dev` before (679 to 802 ms). The 56 bricks of the POC are added in 43 ms by a
  debug build.
- **Not done:** Claude Code connected to the desktop app and asked for a screen in words. The POC was
  drawn by calls to `/mcp` on the development server.
