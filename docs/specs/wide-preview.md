# Wide preview: a board of any extent seen from far out

- **Status:** Approved (2026-12-16), with the recommended answer to the open question. Not built yet.
- **Depends on:** the preview (`engine-optimisation.md`, Baked assets; `live-layer.md`, its bakes;
  `page-settings.md`, its transparency), large bricks (`layouts-without-limits.md`, step 1). All built.
- **Place in the plan:** found by the bench of `layouts-without-limits.md`, step 4, whose frames lie just
  left of a full board. The limit is older than that spec.
- **Design:** no render proposal: nothing new is on screen, what is missing from far out comes back.

## Objective

Zoomed out under 1/64 (about 1.6 %), the page draws no brick: it shows the preview, one image of the
board baked by the server, 512 px for each chunk of 32 768 units. That image is refused past 4 096 px,
so 8 chunks, 262 144 units. A board may go from −262 144 to 262 144 on each axis, so be 16 chunks wide.

On a board wider or taller than 8 chunks the server gives up each bake of the preview, with a line in
its log and nothing on the page. Reproduced on 2026-12-16 with twelve boxes at x = −200 000, then twelve
at x = 150 000:

- seen whole, the board shows the first twelve only, though all 24 are saved;
- it is the same once the board is opened again: the others look lost until one zooms in on them;
- whatever is changed afterwards does not show from far out either, anywhere on the board;
- each change makes the server read every brick again for a bake it then gives up.

Any board must show all it holds, at any zoom.

## Use cases

1. **A person lays out two groups of screens far apart**, 350 000 units from one end to the other.
   Shift+1 shows both.
2. **A person moves a frame** from one end of such a board to the other, and zooms out: within the usual
   delay (10 s between two bakes) it shows at its new place and no longer at the old one.
3. **A person opens a board of before** whose preview was given up: it is baked again by itself, and
   shows everything.
4. **A person whose board is within 8 chunks** sees no difference, to the pixel.

## Key functionality

1. **No extent is refused.** A board of up to 16 × 16 chunks, the most there can be, has a preview.
2. **Past 8 chunks on either axis, a chunk's tile is 256 px** rather than 512. The image stays within
   4 096 px a side whatever the board, so it costs no more memory or bytes than the largest of today.
3. **Within 8 chunks, nothing changes:** tiles of 512 px, the same pixels.
4. **Both ways.** A board that grows past 8 chunks goes to 256 px at its next bake. One that fits in 8
   again goes back to 512 px.
5. **A preview left behind is caught up** at the server's start, as any bake the last run left undone.

What it looks like: seen whole, a board wider than 8 chunks has at most about 1/260 px a unit on a
window 1 000 px wide, where a chunk takes 125 px of the screen: a tile of 256 px is still finer than
that. Only between 0.8 % and 1.6 % of zoom is the image drawn larger than it is, so a little soft, up to
twice; past 1.6 % the bricks themselves are drawn.

## Technical requirements and design

- **Server, `bake.rs`.** The tile's side is chosen from the span of the chunks to show: 512 px up to 8,
  else 256. `preview_tile` already halves its level-0 tiles until the side wanted; 256 is one more
  halving. The refusal in `preview_atlas` goes.
- **A patched bake** (only the chunks that changed) reads the tile's side from the image stored, its
  width over its columns. It gives way to a whole bake when the board grows out of the image, as today,
  and when the chunks in use fit in 8 again while the image is at 256 px.
- **Nothing stored changes:** no migration, no new field. The description already gives the columns and
  the rows, and the page has the image's size.
- **Front, `board-tiles.ts` and `board-renderer.ts`.** The tile's side is the image's width over its
  columns, in the cut of the atlas, the scale of its sprites and the GPU memory counted. `TILE_PX` goes.
- **The thumbnails** of the pages and of the insides have an image of their own and are not concerned.

### Why not the others

- **An image of 8 192 px:** four times the memory (358 MB with its mipmaps) on a board that may hold
  two boxes, and some graphics cards refuse it.
- **Several images, only where something lies:** always sharp, but a format, a route and a loading of
  their own, for a softness that shows over one step of zoom only.

## Acceptance criteria

1. The two groups of the objective both show at Shift+1, on the page that made them and once opened
   again (e2e).
2. A board of 16 × 16 chunks, a brick in each corner, has a preview of 4 096 × 4 096 px with the four.
3. A brick moved on a wide board leaves its old place and shows at the new one after the next bake.
4. A board past 8 chunks, then back within, has tiles of 512 px again.
5. The gallery, Northline and the bench's 1 000 000 bricks give the same preview, byte for byte.
6. The bench's preview figures stay within their baseline, and its log no longer says a bake failed.

## Out of scope

- The board's own extent, ±262 144 units.
- The time a whole bake of the preview takes on a full board.

## Open questions

1. **The softness between 0.8 % and 1.6 %** on boards past 8 chunks. Accepted on 2026-12-16; the other
   way was the several images above.

## Validation

`cargo test` for the bakes (criteria 2 to 4), a unit test of the cut on the page, an e2e test for
criterion 1, the previews compared before and after for criterion 5, then `pnpm check:full` and the
bench.
