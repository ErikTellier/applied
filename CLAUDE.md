# applied

A whiteboard that must stay fluid with a million objects ("bricks"): the engine comes first,
then editing, then collaboration. Rust server on SQLite (`crates/`), React + PixiJS front
(`apps/web`), Playwright e2e and bench (`apps/e2e`), Tauri desktop app (`apps/desktop`).

## Commands

From the root; `pnpm bootstrap` (creates `.env`) runs by itself. No database server, no Docker.

| Need                                 | Command                                                         |
| ------------------------------------ | --------------------------------------------------------------- |
| Verdict after each edit, in one line | `pnpm quick` (`--since dev` for the whole branch)               |
| Gate before a commit                 | `pnpm check` (prettier, typecheck, lint, unit and server tests) |
| Check and e2e, before merging        | `pnpm check:full`                                               |
| E2E: changed specs, or one file      | `pnpm test:e2e:changed`, `pnpm test:e2e -- tests/<file>`        |
| Run the app (front :4311, API :4310) | `pnpm dev`                                                      |
| Fill the dev board                   | `pnpm seed --count 100000`, or `pnpm seed --kind diagrams`      |
| Benchmark                            | `pnpm bench:merge` (see the `bench` skill)                      |
| Where the time goes: play, compare   | `pnpm session`, `pnpm session --against <recording>`            |
| A recording told, or exported (OTel) | `pnpm session report last`; `pnpm session export <recording>`   |
| Desktop installer, release           | `pnpm desktop:build`; `pnpm release <patch\|minor\|major>`      |

`pnpm quick` runs only the sides of the last edit (front: types, oxlint, related tests; server:
fmt, clippy, tests) and says what it did not run. For an engine, UI or API change, also look at
it in the running app (the `run` skill): tests do not see what a person sees. The `?stats` URL
parameter shows the frame time and bricks on screen. `pnpm seed` erases the dev board.

Formatting is done by a hook, and a guard refuses what cannot be undone: neither needs your care.
A hot path (rendering, selection, loading, saving) needs `pnpm bench:merge` before a merge.

## Way of working

The conversation on the main checkout discusses and delegates, never builds; builders work in warm
worktrees (`pnpm stands`, the `conduct` skill), and the main checkout only writes `docs/` (a hook holds it).

## Conventions

- **Language:** code, comments, specs, commits and the UI's texts are in English, so any reader
  can take over.
- **Specs first:** a feature starts as `docs/specs/<name>.md` (Status, Depends on, Objective,
  Use cases, Key functionality, Technical requirements and design, Acceptance criteria, Out of
  scope, Open questions, Validation), approved by the user before it is built. An "As built"
  section records the differences afterwards.
- **Comments:** every file opens with a comment saying what it is and why. Exported functions
  carry a block with `Args:`, `Returns:` and `Purpose:`. Comments say why, in full sentences.
- **Performance is a feature:** no per-frame allocation on hot paths, data in typed arrays
  (columns) rather than objects, nothing uploaded to the GPU when nothing changed. Engine logic
  stays apart from PixiJS so it is unit tested without a GPU.
- **Branches:** work on `feature/<name>` or `fix/<name>` from `dev`, merged back once the user
  agrees. `main` holds only what is released: never commit or push to it, and release only when
  asked. The pre-push hook runs the checks; never skip it (`--no-verify`).
- **Commits:** a title `Feature: what it does, in words`, a list of what was built and why, the
  figures measured, then `Spec: docs/specs/<name>.md`.

## Known issues

- `board-history.spec.ts` (~48 s) sets the e2e suite's duration; splitting it would shorten it.
- The bench's "dropped frame" is lenient on a fast display (see the `bench` skill).
