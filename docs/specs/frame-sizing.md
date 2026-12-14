# Frame sizing: free gap and padding, hug and fill

- **Status:** Approved (2026-12-14), with the proposed answers to the open questions.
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
