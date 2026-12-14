# The MCP's visual settings: what a person can set, an agent can set

- **Status:** Approved (2026-12-14), with the proposed answers to the open questions.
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
