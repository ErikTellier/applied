# Handoff, 2026-12-17: variables, prefabs and playable screens, built in parallel

This note says where the work on `docs/specs/variables-and-prefabs.md` stands and how to pick it up
on another computer, in a new Claude Code session. Claude's memory is kept per computer, so what
the sessions learned is written here.

## Where it stands

- **The spec** was approved on 2026-12-17, with the recommended answer to each open question. It
  was built in seven lanes at once: the gestures here, and six side sessions, each on its own
  branch.
- **Branch `dev`** holds all seven steps, merged through `feature/variables-and-prefabs`. Nothing
  is merged into `main`, which is at v0.3.0.
- **Checks:**
  - `pnpm check` passes on the merged branch: 11 tasks of 11, 1 232 web unit tests, and every
    server test.
  - No lane ran the full e2e suite green: six suites ran at once, so the PC sat at 100 % CPU and
    tests timed out. Each lane's own e2e spec passed alone, except the prefabs' spec, which never
    ran (see below).
  - The bench has not been run on any of the new scenarios.
- **What each lane built.** Each lane's commit says what it built and why:

| Step                   | Items        | Merged from                  |
| ---------------------- | ------------ | ---------------------------- |
| 1. Gestures            | 1–6          | `feature/vp-gestures`        |
| 2. Variables           | 9–17         | `claude/vp-variables-d1cd62` |
| 3–4. Prefabs, variants | 22–31, 48–49 | `claude/vp-prefabs-a17de3`   |
| 5. Play                | 32–39        | `claude/vp-play-dfa4ea`      |
| 6. Versions            | 40–42        | `claude/vp-versions-9a9d32`  |
| 7. Remarks             | 43–47, 50    | `feature/vp-remarks`         |
| Tools                  | 7–8          | `claude/vp-tools-dd7ad9`     |

- **Gestures:** the outer object first, in and out by the keyboard, Alt copies and measures.
- **Variables:** colours, numbers and text styles, and the Dark mode.
- **Prefabs, variants:** prefabs and their variants, with the agents' tools.
- **Play:** links between screens, screens played, frames that scroll.
- **Versions:** save a version, open it read only, go back to it.
- **Remarks:** remarks on elements, with the agents' tools.
- **Tools:** copy and paste a look, the pipette, fields that count, rulers and guides.

## Left to do

Nothing of the first list: the joins between lanes, the gallery, the planned corrections and the "As
built" were done the same evening, in six more lanes merged into `feature/vp-joins`. The differences from
the spec are in its "As built". The bench's figures are in `docs/bench/`.

## Known issues

- **Parallel lanes:** six e2e suites at once saturate this PC. Next time, run only one lane's e2e
  suite at a time.
- **The desktop app** must be built again (`pnpm desktop:build`): five new migrations, and an older
  app refuses the board.

## To resume on another computer

1. `git fetch`, then `git checkout dev && git pull`.
2. `pnpm install`, `pnpm --filter @applied/contracts build`, then `pnpm check`.
3. `pnpm seed --kind diagrams`, then Play on the gallery's "Visual POC" page, to see it all at work.
