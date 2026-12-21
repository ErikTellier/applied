---
name: bench
description: Run or read the applied benchmark (pnpm bench, bench:quick, bench:merge, bench:baseline), and what to run after a change on a hot path (rendering, selection, loading, saving). Use before a merge that touches a hot path, when a bench figure fails, or when asked for a benchmark.
---

# The benchmark

Bench figures to hold: a 16.7 ms median frame and under about 1 % dropped frames at 1 000 000
bricks. Tell the user before running it: it opens Edge windows (and the desktop app's).

## Which command

| Need                                         | Command                         | Time      |
| -------------------------------------------- | ------------------------------- | --------- |
| Before a merge, a change on a hot path       | `pnpm bench:merge`              | ~1 min 30 |
| The scenarios of what changed                | `pnpm bench:quick -- -g <name>` |           |
| Shorter plays of everything                  | `pnpm bench:quick`              | ~2 min    |
| Everything (only before a release, or asked) | `pnpm bench`                    | ~25 min   |
| Keep the last run as the baseline            | `pnpm bench:baseline`           | <1 s      |

## How it runs

- Its own stands (ports 4325-4338, SQLite files in `apps/e2e/boards/`), seeded once and kept
  between runs. The desktop scenario drives `target/release/applied.exe` (built by
  `pnpm desktop:build`) over WebView2's debugging port 4339, and is skipped when it is not built.
- The windows must stay visible, because a hidden page gets fewer animation frames, and the
  screen must be on. They open on another screen than the main one when there is one
  (`BENCH_WINDOW=x,y` picks the place) and never take the keyboard, so the PC can be used
  meanwhile, a game included. The figures are those of the main screen's rate.
- `bench:merge` plays the scenarios tagged `@merge` (2 s each) and measures a failed one once
  more. It is held to the same baseline with wider margins (times twice + 50 ms, frames
  - 11.5 ms), as the PC is busy with other apps; it prints its figures and keeps none. A scenario
    for a new hot path takes the tag in place of one like it, so the run stays under two minutes.

## The guard

Every scenario is held to the spec's absolute thresholds and to `docs/bench/baseline.json`, the
figures this machine last reached. A figure worse than its baseline by more than its kind's
tolerance fails (`apps/e2e/bench/baseline.ts`: times +25 % + 25 ms, frame intervals +1.5 ms,
dropped share +0.5 pt + 2 frames, bytes +5 %, heap +25 %). The baseline is only compared on the
machine that measured it. Once a change's figures are accepted (better, or worse on purpose), run
`pnpm bench:baseline` and commit the baseline with the change. The run prints the figures that
are clearly better. Record the figures in the commit message.

## Known flaw

A frame counts as dropped past a fixed 33 ms (`DROPPED_MS`): 2 frames at 60 Hz but 6 at 180 Hz,
the display's rate when the baseline was taken. On a fast display "dropped" is more lenient than
the spec meant.
