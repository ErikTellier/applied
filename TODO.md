# To do

What is left after the insides engine (docs/specs/insides.md, 2026-12-11). The first part is
needed before its bench baseline can be taken again; the rest is the spec's remainder, then what
the insides open.

## Before the baseline is taken again

- [ ] **Arrows at cold open, +15 % against main** (722 → 832 ms, 100 000 arrows): the arrows'
      snapshot holds every place in float64. Write float64 only for the arrows that lie in an
      inside's region, float32 for the others (docs/bench/2026-12-11-insides.md, Open 1).
- [ ] **Live bake of a chunk, +32 % against main** (449 → 591 ms): profile `bake_changes` on the
      1M board; keep the server's columns f32 below `INSIDE_ORIGIN`, read the inside columns only
      for frames (Open 2).
- [ ] **`1m-memory gpu` +8 MB** (8 bytes a brick) seen once: measure it again, explain it.
- [ ] Run `pnpm bench` whole on main and on the branch, then `pnpm bench:baseline` and commit the
      baseline: today's is from 2026-12-09, before eight features, and main itself fails it.
- [ ] Two e2e specs fail now and then under load (`board-pencil` "selects a stroke…", `board-routing`
      "routes an elbow…" and before them `arrow-routing.spec.ts` in the unit tests): see whether
      main has them too, and make them wait on the state rather than on time.

## Found on the way

- [ ] **A board made again from scratch serves the old one from the browser's cache.** Chunks,
      arrows and the preview are served `immutable` under `/v1/board/{version}/…`; a new board
      file starts again at version 1, so a browser that saw the old file's versions shows its old
      chunks (seen with `boards/dev.db` set aside and seeded again: Brave showed the old gallery).
      Put an id of the board file in those URLs (drawn at its creation), or start a new file's
      version past a random offset.

## The insides, still to build (docs/specs/insides.md)

- [ ] **The drop rule**: bricks dropped wholly inside a compact frame move into its inside (scaled
      by its scale), and out of it when dragged out of its box.
- [ ] **Shift+Delete**: a frame removed, its contents kept (moved back out of its region when it
      had an inside).
- [ ] **Deleting a compact frame**: today its region's bricks stay, unseen (no cascade); undo
      brings them back. Decide whether a delete takes them, in the same step.
- [ ] **Arrows between an inside and the outside**: out of scope in the spec, and not tried: what
      an arrow anchored across levels does is undefined today.
- [ ] **Alt and a corner, tried by hand**: built, but neither unit-tested nor tried in the
      app (the browser tool cannot hold Alt during a drag); test it and add an e2e spec.
- [ ] **e2e specs** for the insides: zoom into a frame, the crumbs, Escape, double click,
      Ctrl+Alt+F, Alt and a corner.
- [ ] **Bench scenarios** for the insides: panning and zooming through 32 compact frames on the
      1M board; entering an inside of 100 000 bricks.
- [ ] **Texts in nested passes** are the GPU's only, and pictures, icons and arrow labels are not
      drawn in an inside seen from outside: draw them, or say so in the spec.
- [ ] **The parent's title** drawn around an inside is the GPU's, unreadable at small zooms.
- [ ] **Escape on the board** flies to the whole board; it could keep the frame left in view.
- [ ] **Copy and paste of a compact frame**: the copy shares the original's inside id; it should get
      a new id and a copy of the region.
- [ ] **Search** across insides, and the minimap or overview of the levels.

## Later (out of scope of the engine)

- [ ] Kinds of diagram on an inside (a profile and its rules: a table, a sequence…), refused for
      now: only mechanisms that compose.
- [ ] The same inside shown in two frames (a reference).
- [ ] Presenting level by level.
