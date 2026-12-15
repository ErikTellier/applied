# Frame sizing: free gap and padding, hug and fill

- **Status:** Built (2026-12-15), see As built.
- **Depends on:** container layout and auto layout (`docs/specs/container-layout.md`,
  `docs/specs/auto-layout.md`, done), the Storage of `docs/specs/figma-like-pocs.md` (layout's
  free gap and padding, the brick's `sizing`), the inspector's rework (`ui/inspector/frame.tsx`).
  Wave 2.
- **Place in the plan:** item 2 of the user's list, 2026-12-14: "gap et padding libres, avec hug et
  fill".
- **Design:** the canvas's Frame panel, https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW.

## Objective

A frame with a layout behaves like Figma's auto layout, enough to build a screen: any gap and
padding in units, a frame that hugs its children or keeps a fixed size on each axis, and a child
that hugs its content, keeps its size or fills the space left.

## Use cases

1. **A card:** a frame in Column, gap 12, padding 20, width fixed at 320, height Hug. Its title, a
   text and a button stack; the frame grows with them.
2. **A button row:** a frame in Row, width fixed at 320. "Cancel" hugs its text; "Pay" fills: it
   takes the width left.
3. **A full-width child:** in a Column, a divider fills the width; the texts hug theirs and align
   Start.
4. **A board made before:** every frame keeps its look; its gap and padding show their units (8,
   16…) in the fields.

## Key functionality

1. **Free gap and padding:** fields from 0 to 255 units, the old sizes as presets (0, 8, 16, 24,
   32; graph modes 16 to 64). The free value is stored with the layout's bit 31; the presets keep
   the old encoding, so an unchanged frame keeps its bits.
2. **A frame's size per axis:** Fixed or Hug (`sizing` of the frame). Along the layout's direction
   it is Hug by default (today's behaviour); across it, Fixed by default (today's). Hug across
   makes the frame as wide as its widest child plus its padding. A Grid's width is Fixed only.
   Graph modes stay Hug both ways.
3. **A child's size per axis:** Fixed, Hug or Fill (`sizing` of the child), shown in the child's
   Layout section when its parent has a layout: W and H fields gain a menu (Fixed · Hug contents ·
   Fill container).
   - **Hug** fits a box to its text (`fitBox`, `textHeight`), a frame to its children.
   - **Fill** along the direction shares the space left between the children that fill, equally;
     across the direction it is today's children Stretch.
   - The frame's Children setting (Stretch, Start, Middle, End) stays: Stretch sets every child's
     cross axis to Fill unless the child says otherwise.
4. **Typing a size wins:** typing W on a child that fills sets it to Fixed, as in Figma.
5. **Nested layouts** keep today's passes (at most 8) and their limits (2 047 units).

## Technical requirements and design

- Contracts, both languages: `place_children` / `placeChildren` and the graph modes read the free
  gap and padding and each child's `sizing`; new fixtures in `layouts.json` (hug, fill shared
  between two and three children, a fixed frame across, mixed).
- Front: `board/layouts.ts` (the passes, Hug of a text through `fitBox`), `selection-overlay.ts`'s
  badge ("Column · 12"), `ui/inspector/frame.tsx` and the child's W / H menu in
  `ui/inspector/sections.tsx`' Layout.
- Server: `agents/board.rs` no longer snaps a gap or padding to the table (that part may wait for
  `mcp-visual-settings.md`), `diagrams.rs` and `seed.rs` unchanged.

## Acceptance criteria

1. Every frame made before lays out exactly as before (the fixtures of today pass unchanged).
2. The three use cases lay out as written, in both languages (fixtures).
3. Undo of a gap, a padding or a sizing gives the layout back in one step.

## Out of scope

- A padding per side, space-between, min and max sizes, wrap, absolute children in a layout:
  follow-ups if agents ask for them.

## Open questions

1. A padding per side (top, right, bottom, left) is common in Figma's POCs. Proposed: one value in
   this step; four is a follow-up.

## Validation

- `pnpm check`, `pnpm check:full`, `pnpm bench:quick -- -g layout` if a scenario covers layouts.
- The gallery's frames with layouts looked at, then a card and a button row built by hand.

## As built

- **How Fixed is told from "never set".** A `sizing` of 0 is every brick before and keeps the
  layouts' defaults: a frame hugs along its direction and is Fixed across; a child keeps its size
  along and takes the frame's Children setting across. Any other value says both sides as they are
  stored (0 Fixed, 1 Hug, 2 Fill). That leaves Fixed both ways without a value, as it packs to 0:
  it is stored as **Hug both ways (5) on a brick sized by hand** (`handSized`), which means nothing
  else, as such a brick no longer follows its content. `sizesOf` / `storedSizes` (`sizes_of` /
  `stored_sizes`) are the only places that know it. So whoever writes a `sizing` writes
  `handSized` with it: false for Hug both ways, true for the rest (the MCP wave must).
- **Setting one side sets both:** the other side is written as it was by default. A child given
  Hug in height while its frame's Children are Stretch is then Fill in width for good, whatever the
  Children setting becomes.
- **Placement:** `placeChildren` takes the frame's sizes and each child's (`sizes`, `least`); in
  Rust `place_sized` does, `place_children` being it with none, so `diagrams.rs` is unchanged. The
  cases of before pass with their values unchanged; 15 cases were added to `layouts.json`, the
  three use cases among them.
- **Decisions the spec left open:**
  - A frame Fixed along its direction is never shorter than what its children need: it grows to
    hold them. A frame holds what lies inside it (nothing stores a parent), so a child that
    overflowed would be lost to the layout. In the same way it is never narrower than the least
    side of a child that fills it, nor than its free padding.
  - A child that fills along a frame that hugs has no space to share: choosing Fill in the menu
    sets that frame's side to Fixed in the same step, as Figma does. Stored so by other means, it
    keeps its own length.
  - A frame that hugs across is as wide as its widest child, those set to Fill left out unless all
    are. Children merely stretched count with the width they have, so such a frame does not shrink
    until one of them is sized.
  - Least sides (8 for a rectangle or an ellipse, 16 for a free text, 40 for the others) are kept
    when the space left is shared; the others share the rest.
  - In a Grid, Fill is the cell's width and the row's height. In a graph a child may hug its text;
    Fill is not offered.
- **A child stays its frame's** while a change does not move it, even when the change leaves it
  outside the frame's box: the frame typed narrower, the child typed or written wider. Before, it
  dropped out of the layout. A stretched box still following its text then grows in height.
- **Fixed on the way:** an icon in a Stretch layout was made wider than tall, which the server
  refuses; it now keeps its square. The badge of a graph frame showed the wrong gap.
- **Inspector:** the gap and the padding take 0 to 255, their old sizes behind the chevron; the
  layout keeps its old bits while both are presets of its mode. W and H show the size with a muted
  "Hug" or "Fill" after it (the canvas shows "Hug" alone), so it can be read and typed, and their
  chevron opens Fixed, Hug contents, Fill container, those that apply. A free text's H stays Auto.
  Past 100 bricks selected, the menus are not offered. Handles are left on the Fixed sides only.
- **Server:** the agents' own layout pass (`agents/layout.rs`) places with the sizes too, or an
  agent's edit would have undone what a person set. It does not measure texts: a child that hugs
  keeps its size there until the page next changes its frame. `agents/board.rs` is unchanged: it
  still snaps gaps and paddings, and its `width` and `height` set `handSized` without a `sizing`.
- **Limits:** a child Fixed wider than its frame across, its frame not hugging, sticks out of it
  as before, and is lost to the layout at the next change.
- **Figures:** level with `dev` on the same PC, see the plan's As built (`figma-like-pocs.md`, Wave 2).
- **A text that hugs** is measured in its own font and line height (`typography.md`), joined at the
  merge.
