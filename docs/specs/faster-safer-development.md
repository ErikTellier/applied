# Faster, cheaper, safer development: a short feedback loop, and one conversation that delegates

## Status

Draft (2026-12-20), open: the user is still adding to it. Nothing is built. Each step is approved
on its own before it is built.

## Depends on

- `releases.md`: the branches, the checks before a push, the release's workflow.
- The template `template_nestangular` (`tools/`, `.claude/hooks/`), which the guard and the hooks
  come from.
- Four articles by Anthropic, listed under Sources.

## Objective

Build as fast as possible, for as few tokens as possible, without losing what is already safe. One
idea carries the rest: **the shorter and the surer the feedback loop, the smaller the model that can
do the work, and the less anything holds it up.**

1. **The loop comes first.** An agent that changes a line knows within seconds, in a few lines of
   text, whether it is right. It waits less, reads less, and corrects itself without anyone.
2. **The conversation the user talks in never builds.** It discusses, writes the spec, splits the
   work, gives each piece to a builder on the cheapest model that can do it, and judges the proof. It
   stays short, so each of its turns stays cheap, and it stays free to answer.
3. **The checks take the place of the user's eye,** and a mistake that cannot be undone is refused by
   a tool, not by a sentence in a prompt.

Today, 350 of the last 355 commits on `dev` (two weeks, merges left out) carry the signature of one
model, Opus 5.5, whatever the size of the work. And after one line changed in the server, its full
tests take about two minutes.

## Use cases

1. **An idea while work runs.** A builder is on the page tree. The user describes a fault in the
   formulas: the conversation answers at once, and gives the fault to a second builder.
2. **A big feature.** The user approves a spec. The conversation proposes the pieces, what can run
   side by side, and the model of each. On the user's go, the builders start.
3. **A small fix.** One sentence from the user, one builder, one result with its proof. No plan, no
   team.
4. **A builder is stuck.** Its checks fail three times: it stops and says what blocks it. The
   conversation raises the effort or the model, or asks the user.
5. **A dangerous command.** A builder tries `git reset --hard` or a release: refused, or asked,
   before it runs.
6. **The user comes back after an hour.** One message says what is finished, what was checked and
   how, what waits for a decision.

## What we take from the articles

| What they say                                                                                                          | What we do                                                                       |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| One main session can split the work, start the others and follow them                                                  | The conductor, below                                                             |
| What replaces the person: the model steers, auto mode approves, rules say no, checks judge                             | Rules for what cannot be undone, hooks for what must run, the model for the rest |
| End-to-end, property and differential tests are the hardest to fool                                                    | Property tests on the binary formats and the formulas                            |
| Run the real app; write how in a `verify` skill                                                                        | `verify`, made from today's `run` skill                                          |
| A change must not be able to modify the check that judges it                                                           | The guard asks the user before a check's file changes                            |
| One well-tuned reviewer beats several                                                                                  | One fresh review per change, with a `REVIEW.md`                                  |
| A new gate starts by observing                                                                                         | Each new gate logs for a week before it blocks                                   |
| Start on Opus 5.5 at medium; Sonnet 5.5 for scoped work; Haiku 5.5 for reading; Fable 5.2 for the hardest              | The table of models, below                                                       |
| Before a bigger model: give it a way to check itself, then one more level of effort                                    | The order of escalation, below                                                   |
| Instructions for older models now cost more than they give                                                             | `CLAUDE.md` is cut down                                                          |
| **A warning:** mandatory delegation and fixed roles can cost more (about +55 % per task in their support-desk example) | Delegation is shaped to save tokens, and measured (item 4)                       |

### Where we depart from them, and why

The articles advise letting Claude choose when to delegate. Here **building** is always delegated, to
save tokens and keep the conversation free. Their warning is about a helper that looks up again what
the main agent looks up too; item 4 says how we avoid paying twice.

## Key functionality

### 1. The conductor

The conversation opened on the main checkout:

- **does:** discuss, write and correct specs, read, split, start builders, check their proof,
  merge into `dev` once the user agrees;
- **does not:** change code, tests or configuration.

**The rule that holds it: in the main checkout, Claude writes only under `docs/`.** Code is written
in worktrees. A hook before each edit looks at the file's path, so the rule needs no knowledge of
who is asking, and covers the three cases:

| Who                                               | Where it works    | May change code |
| ------------------------------------------------- | ----------------- | --------------- |
| The conversation                                  | the main checkout | no              |
| A builder started by it (a subagent)              | its own worktree  | yes             |
| A separate session, for work the user will follow | its own worktree  | yes             |

It also ends a present fault: work left uncommitted in the main checkout, on a branch that `dev`
has passed (on 2026-12-20, 39 commits behind). The user's own edits are never concerned.

The hook stops a drift, not an attack: a shell command can still write a file. The guard (item 5)
catches the usual ones.

### 2. The brief and the report

**A brief** says: the goal and why, what done means (a check that passes or fails), the files or the
area, what is out of scope, the decisions already made. It does not give the steps.

**A report** says: what changed, the proof (the command and its output, a screenshot for what is
seen), the decisions taken, what was not checked, the branch. A report without proof is sent back
once.

The conversation reads the diff's summary and the proof, and opens the code only where the risk is
(item 7). It tells the user in a few lines.

### 3. The right model

The cheapest that can do it, going up only on a failure:

| Work                                                                                | Model      | Effort |
| ----------------------------------------------------------------------------------- | ---------- | ------ |
| The conversation (decided by the user, for now)                                     | Opus 5.5   | medium |
| Long reading: search in many files, logs                                            | Haiku 5.5  | medium |
| Mechanical work the checks judge whole: renames, dead code, moved files             | Sonnet 5.5 | low    |
| Scoped building: a fix with a known cause, UI from a spec, tests, the gallery, docs | Sonnet 5.5 | medium |
| Hard building: engine, rendering, routing, formats, migrations, saving, performance | Opus 5.5   | medium |
| A fault whose cause is not known                                                    | Opus 5.5   | medium |
| A review, where there is one (item 7)                                               | Sonnet 5.5 | medium |
| A review of a risky path                                                            | Opus 5.5   | medium |

- **When a piece fails:** first, could the builder check its work? If not, the loop is repaired, not
  the model. Then one more level of effort; then the next model up, at a lower effort. Fable 5.2
  (twice the price of Opus per token) is only reached that way, or for a major refactor the user
  agrees to.
- **Why start low:** in Anthropic's figures, Opus 5.5 at low with only the failures run again at high
  passed about 97 % of the tasks for $0.17 each, against 95.3 % for $0.29 with everything at high.
  That only works when a check says by itself what failed: the loop pays for the cheap model.
- A clear spec is not enough to go down to Sonnet: an optimisation can be clearly specified and hard.
- The table is a start, corrected from what is measured here (item 10), not from opinion.

It is written as two agent definitions, not a team of roles: `builder` (Sonnet 5.5 by default, the
model and effort given at each start) and `scout` (read only, Haiku 5.5). The table itself is in a
`conduct` skill, loaded by the conversation alone, so that builders do not carry it.

### 4. Where the tokens go, and how fewer are spent

Each turn sends the whole conversation again. On Opus 5.5 that costs about $0.03 a turn at 150 000
tokens of context, and $0.004 at 20 000 (Anthropic's figures). Hence:

| What costs                             | What we do                                                                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A long conversation, paid at each turn | Long reading, logs and building happen in a builder's own context; only its short report comes back                                              |
| A builder that reads everything again  | The brief gives the files, the lines and the decisions already found; it points to the spec instead of telling it again                          |
| Several agents on the same files       | One builder carries a piece from end to end (code, tests, proof); no chain of architect, coder and tester; pieces are cut by the files they need |
| The output of checks                   | A check that passes prints one line; one that fails, its first failures only. The server's tests print 40 KB today when **everything passes**    |
| Instructions, loaded by every builder  | `CLAUDE.md` is cut down (9.6 KB today), and the rest is in skills read when needed                                                               |
| A model bigger than needed             | The table above, from the bottom up                                                                                                              |
| Work done twice                        | A builder stops after three failures and says why, instead of going round in circles                                                             |
| A review that finds nothing            | None for a small change the checks cover; one round for the others                                                                               |

The conversation still reads by itself what takes a few calls: starting an agent for that costs more
than it saves. A very small change is given away like the rest, with a brief of two lines; the
measures say whether that holds.

### 5. The guard: what cannot be undone

From the template's `guard.mjs`, adapted to this repository, and deny rules in
`.claude/settings.json`. The test for a rule: if Claude gets it wrong once, can it be taken back?

| Refused                                                                               | Asked to the user                                                                                                  |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| A forced push, `--no-verify`                                                          | A release (`pnpm release`, `node scripts/release.mjs`)                                                             |
| `git reset --hard`, `git clean`, `git stash drop`, `git checkout -- …`, `git restore` | A change to a file that holds a check (`.claude/`, `.githooks/`, the lint and type settings, the bench's baseline) |
| A direct commit on `main`                                                             | A push to `dev`                                                                                                    |
| Reading the updater's signing key (`~/.tauri/`)                                       | A new dependency                                                                                                   |
| Opening the user's own board in a test                                                |                                                                                                                    |

Today `Bash(node scripts/*)` is allowed without a question, and `scripts/release.mjs` publishes a
version: that rule is replaced by the scripts that are safe, by name.

Claude Code's sandbox does not exist on native Windows, so it is not counted on here.

### 6. The feedback loop

**What an agent waits for today,** measured on 2026-12-20 on this PC (the front on a branch behind
`dev`, to be measured again; the server on `dev`):

| After a change                          | Today                                                                                                   | Within reach                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Front: the types                        | 7 to 11 s                                                                                               | **3 s**, incremental                                                                   |
| Front: the lint                         | 47 s                                                                                                    | **under 2 s** with oxlint; ESLint stays before a push, for what oxlint lacks           |
| Front: all 1 327 unit tests             | 28 s                                                                                                    | **6 to 8 s**, without isolation between files                                          |
| Server: does it compile                 | 1.5 s                                                                                                   | as it is                                                                               |
| Server: the tests of one file           | 7.5 s                                                                                                   | as it is, once the agent knows which file                                              |
| Server: all the tests, one line changed | **about 2 min** (39 s to build, 87 s to run)                                                            | about 30 s, to be proved: the 54 test programs made one, linked once, run side by side |
| A new worktree, before the first check  | **about 5 min and 16 GB** alone; 15 s of install and 2 min 30 of build when the build is shared (below) | a few seconds: a warm worktree, used again                                             |

**One command, `pnpm quick`,** for the agent to run as often as it likes:

- it finds what changed and runs only the sides concerned, side by side: types, lint and tests of the
  front; compilation, clippy and the tests of the files touched on the server;
- **under 10 s for the front, under 15 s for the server**;
- it prints one line when all is well, otherwise the first failures with their file and line, and
  never more than about 2 KB (the whole output is kept in a file, for the rare need);
- it says what it did not run.

**What runs by itself:**

| When                         | What runs                                                           | Target         |
| ---------------------------- | ------------------------------------------------------------------- | -------------- |
| After each edit              | Prettier, then oxlint on the file                                   | under 2 s      |
| When a builder says it ends  | `pnpm quick`, then the end-to-end files of what changed             | under 60 s     |
| Before a push                | As today (`pnpm check`, `pnpm check:full` for `dev`), and the audit | under 2 min    |
| Before a merge, on hot paths | `pnpm bench:merge`                                                  | about 1 min 30 |

When the checks fail at a builder's end, it gets the failures and goes on; after three failures it
stops and reports. On Claude Code the hook must end with exit code 2 for that: any other code is
taken as a broken hook, and the builder simply ends.

**Seeing the app is part of the loop.** Each warm worktree has its own ports and board, so that a
builder opens the page, looks and clicks without waiting for a build, nor for another builder.

Which typed rules oxlint really covers is checked against ESLint before anything is moved.

### 7. Proof that is hard to fool

- **`verify`:** today's `run` skill, completed: start the app, go through what changed, try what
  should fail, show a screenshot. It must work from a fresh worktree, several at a time, so each has
  its own ports and its own board.
- **Property tests** (`proptest` in Rust, `fast-check` in the front), where an unnoticed fault
  costs the most: a chunk encoded then decoded is the same; Rust and TypeScript read the same bytes
  alike; undo then redo gives back the same board; a formula written then read again gives the same
  value.
- **The review:** for a change on a risky path or of some size, one fresh reviewer, guided by a `REVIEW.md` of about fifteen lines. In
  this repository, the worst is **a board lost or damaged**; then a frame dropped on a hot path. It
  gives a file and a line for each claim, skips what the checks already see, and gives five
  details at most. One round.
- **Risky paths** (migrations, `store.rs`, the binary formats, the updater, the agents' access, the
  release): the conversation opens the diff itself, and tells the user before merging.
- **A miss becomes a rule:** a fault found after the merge gets its test first. Seen twice, it gets
  a lint rule or a line in `REVIEW.md`. An unstable test is repaired or removed with its reason,
  never run again until it passes.

### 8. Security

1. **SQLite.** The bundled version has a published flaw (RUSTSEC-2026-0459): a crafted database
   with its `-wal` file can make queries return memory of the process. A `.applied` project is an
   SQLite file that can come from someone else, so the app is concerned, version 0.4.0 included.
   `rusqlite` goes from 0.37 to 0.41 or later.
2. **An audit before each push,** for Rust (nothing looks at it today) and npm (no known flaw on
   2026-12-20). A flaw blocks; an abandoned package is only listed (five on that day).
3. **The release's workflow.** Its actions are named by tags that can move
   (`tauri-apps/tauri-action@v0`), in the job that receives the updater's signing key. Each is
   pinned to a commit.
4. **A content policy for the window** (`csp` is `null` today), as one more wall: the local server
   is already guarded by a token, the Host it checks and 127.0.0.1.

### 9. Instructions cut down

- `CLAUDE.md` keeps what the code does not say: the commands, the conventions and their reasons. The
  layout goes away; the bench's detail goes into a `bench` skill, read when needed.
- A rule a tool holds is one plain sentence, or nothing.
- The length limits of the template (40 lines a function, 300 a file) are not taken: about 450
  errors today, and they work against the engine. The same for its ban on changing arrays in place.
- `knip` (dead code) is taken: about 207 unused exports reported, to be sorted by hand first, as
  some serve tests.

### 10. Measuring whether it works

Each commit says how it was checked, in a line `Verified:` (`checks`, `app`, `bench`, `none`) and
the model that wrote it is already in its signature. Every two weeks, from git and `/usage`:

- what a piece cost, by model, the conversation's own share apart;
- the time between the user's go and the merge, and how much of it was spent waiting for checks;
- the share of pieces sent back or given to a bigger model, by model;
- the faults found after the merge.

The first measure is taken before step 3, on pieces built as today: without it, nobody can say that
delegating saves anything.

A rule or a step that caught nothing in a month is removed.

## Technical requirements and design

- **The hook of item 1** runs on Edit, Write and NotebookEdit. It finds the checkout from the file's
  path: a worktree's `.git` is a file, the main checkout's is a folder. Outside the repository
  (memory, temporary files), it says nothing.
- **One build for all the worktrees,** tried on 2026-12-20:
  - **Rust:** a second worktree pointed at the first one's build folder took none of the external
    crates again (about 550 of them), only the project's three, and added about 1 GB instead of 16.
    Two worktrees with different code kept their own results side by side: after one changed, the
    other rebuilt nothing. Built at the same time, both finished in 24 s. Cargo's `build-dir` keeps
    that shared part apart from each worktree's own `target`, where the programs that are run
    (`target/release`, `target/dev-server`) stay, so that a worktree never starts another's server.
  - **Front:** turbo's cache is already shared between worktrees: in the second, the front's types
    and tests came from the cache in 0.1 s, against 16 s in the first.
  - **Dependencies:** pnpm already links them from one store; an install takes 15 s.
  - **Not shared:** the running app. Each worktree has its own code, so its own server, ports and
    board; the boards are copied from a seeded file rather than seeded again.
- **Three warm worktrees, used again,** rather than a new one for each piece: installed, built, with
  their ports and board. Between two pieces, one goes back to `dev` on a new branch and builds in
  the background. Claude Code's own isolation makes a new worktree each time, from GitHub's default
  branch or the local `HEAD`: step 3 proves that a builder can be sent to a warm one instead, and
  keeps the built-in way otherwise.
- **A new worktree must build:** on 2026-12-20 the desktop app did not compile in one, as it needs
  `apps/web/dist`, which only a build of the front makes.
- **How many at once:** three builders at most on this PC, one running the end-to-end tests at a
  time, never two benches.
- **Old worktrees are cleaned** once merged: seventeen stood on 2026-12-20. One with uncommitted work
  is shown to the user, never removed.
- **The hooks are Node scripts,** as in the template, with their tests; they run on Windows without
  bash.
- **`REVIEW.md`** is read by the local `/code-review` from Claude Code 2.1.333; this PC's command
  line has 2.1.325, so it is updated first.

## Order of work

| Step | What                                                                                                                                                  | Why in this order                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1    | The loop: `pnpm quick` with its short output, tests without isolation, oxlint, types incremental, the server's tests in one program, the shared build | Everything after it runs it hundreds of times   |
| 2    | Security: SQLite, the audit, the pinned actions, the `node scripts/*` rule                                                                            | Concerns a version already published            |
| 3    | The conductor: the hook, `builder`, `scout`, `conduct`, the warm worktrees. Costs measured before and after, on real pieces                           | The heart of the request, on a loop now short   |
| 4    | The guard and the checks at a builder's end, observing for a week, then blocking                                                                      | Needs real runs to see what it refuses wrongly  |
| 5    | `verify`, `REVIEW.md`, property tests                                                                                                                 | Surer proof allows smaller models, more at once |
| 6    | `CLAUDE.md` cut down, dead code, the content policy                                                                                                   | Cleaning, once the tools hold the rules         |

Steps 1 and 2 hardly touch the same files and can run side by side.

## Acceptance criteria

1. In the main checkout, an edit of a code file by Claude is refused with the reason; one under
   `docs/` goes through; the same code edit in a worktree goes through.
2. While a builder works, the user asks a question and gets the answer without waiting for it.
3. One real feature goes from its approved spec to `dev` without the conversation changing a line of
   code, its report holding the proof.
4. Two builders run their checks at the same time without a port, board or build conflict.
5. A test broken on purpose sends the builder back; after three failures it stops and says why.
6. Each line of the guard's table has its test, and the good commands close to it still go through.
7. The audit reports no known flaw; given the old `rusqlite`, it fails.
8. `pnpm quick` answers in under 10 s for a change in the front and 15 s in the server, on a warm
   worktree; it prints one line when all is well, and at most about 2 KB when not.
9. No test is lost: the front and the server pass as many tests as before step 1.
10. On comparable pieces, delegated work costs less than before step 3, the conversation included. If
    not, the table of models or the way pieces are cut is changed before going on.
11. Each property test fails when the code it covers is broken on purpose.

## Out of scope

- Sessions in the cloud and Claude Code Projects (a beta, whose cloud threads do not read the
  repository's hooks nor its deny rules). To be looked at again once step 5 holds.
- Merging into `dev` without the user's agreement, and releasing without being asked.
- Splitting the big files (`board-engine.ts`, 4 900 lines): a work of its own, easier after this one.
- Mutation tests and a coverage threshold, until the property tests have shown what is missing.

## Open questions

1. **Merging into `dev`:** always on the user's word, as today, or by itself for low-risk work
   (docs, gallery, tests) once the checks pass?
2. **Checks on GitHub:** refused on 2026-12-12 to keep the free minutes. If the repository is public
   now, is it time to look at that again?

Decided on 2026-12-20 by the user: the conversation runs on Opus 5.5 for now; the aim is the lowest
cost, delegation included; the feedback loop is the priority.

## To add

What the user wants to bring in next goes here, before it finds its place above.

## Validation

- [ ] The user approves the direction (items 1 to 6).
- [ ] The user answers the open questions.
- [ ] Each step is approved before it is built.

## Sources

- [Rethinking Claude Code best practices](https://claude.dev/blog/rethinking-claude-code-best-practices/) (2026-12-16)
- [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/) (2026-12-08)
- [How the Claude Code team thinks about verification](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/) (2026-11-16)
- [Which Claude model should you build with?](https://claude.dev/blog/which-claude-model-should-you-build-with/) (2026-11-09)
- Claude Code's documentation: [subagents](https://code.claude.com/docs/en/sub-agents.md),
  [hooks](https://code.claude.com/docs/en/hooks.md),
  [worktrees](https://code.claude.com/docs/en/worktrees.md)
