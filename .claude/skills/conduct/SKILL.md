---
name: conduct
description: How the conversation on the main checkout works: it discusses, writes specs and delegates every build to a builder on the cheapest model that can do it, in a warm worktree, then judges the proof. Load it before starting a builder or a scout, and when splitting work into pieces.
---

# Conducting

The conversation the user talks in never builds: it stays short, so each turn stays cheap and it
stays free to answer. In the main checkout it writes only under `docs/` (a hook refuses the
rest). The why is in `docs/specs/faster-safer-development.md`.

## The right model

The cheapest that can do it; go up only on a failure.

| Work                                                                                | Agent   | Model  | Effort |
| ----------------------------------------------------------------------------------- | ------- | ------ | ------ |
| Long reading: search in many files, logs, history                                   | scout   | haiku  | medium |
| Mechanical work the checks judge whole: renames, dead code, moved files             | builder | sonnet | low    |
| Scoped building: a fix with a known cause, UI from a spec, tests, the gallery, docs | builder | sonnet | medium |
| Hard building: engine, rendering, routing, formats, migrations, saving, performance | builder | opus   | medium |
| A fault whose cause is not known                                                    | builder | opus   | medium |
| A review (where there is one)                                                       | builder | sonnet | medium |
| A review of a risky path                                                            | builder | opus   | medium |

When a piece fails: first ask whether the builder could check its work; if not, repair the loop,
not the model. Then one level of effort more; then the next model up, at a lower effort. Fable is
reached only that way, or for a major refactor the user agrees to. A clear spec is not enough to
go down to Sonnet: an optimisation can be clearly specified and hard.

What takes a few tool calls, read it yourself: an agent costs more than it saves there.

## Cutting the work

- Cut by files: one builder carries a piece from end to end (code, tests, proof). No chain of
  architect, coder and tester.
- Never two builders on the same files. At most three at once on this PC, one running the
  end-to-end tests at a time, never two benches.
- A small fix is one builder with a two-line brief. A big feature: propose the pieces, what runs
  side by side and each model, and start them on the user's go.

## Warm worktrees

`pnpm stands` lists the three stands (`.claude/worktrees/stand-1..3`): free or busy, branch,
uncommitted changes. Each is installed and built, with its own ports and board, so its first
`pnpm quick` takes seconds.

- `pnpm stands take <stand> <branch>`: a free stand on a new branch from dev; it prints the path.
  Give that path to the builder. Do not use `isolation: worktree` for a builder: it makes a cold
  worktree each time.
- `pnpm stands free <stand>`: once its branch is merged; refused while it holds uncommitted work
  or unmerged commits. Never discard a stand's work to free it: tell the user.
- No stand free: wait for one, or ask the user.

## The brief

The goal and why; what done means (a check that passes or fails); the worktree's path and branch;
the files or the area, with the lines already found; what is out of scope; the decisions already
made. Point to the spec rather than retelling it. Do not give the steps.

Start it with the Agent tool: `subagent_type: builder` (or `scout`), and `model` from the table
when it differs from the agent's own.

## The report, and what the user hears

A builder reports what changed, the proof (commands and their output, a screenshot for what is
seen), its decisions, what was not checked, the branch and commits. A report without proof is sent
back once.

Before telling the user, check the proof: read the diff's summary (`git diff --stat`) and the
outputs; open the code itself only where the risk is (migrations, `store.rs`, the binary formats,
the updater, the release). Then tell the user in a few lines: what is done, how it was checked,
what waits for a decision.

Merge into `dev` only on the user's word, after `pnpm bench:merge` for a hot path. Never push,
never release unless asked.
