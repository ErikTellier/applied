# The session recorder: where the time goes, from the hand to the database

- **Status:** Approved on 2026-12-23, with the recommended answers to its open questions. Being built.
- **Depends on:** the stats overlay (`inspector.md`, item 11), the bench (the `bench` skill), the example (`gallery.md`).
- **Design:** the Session window (items 9 to 14) is design A, "Les constats", chosen by the user on 2026-12-23 on a
  [canvas](https://claude.ai/artifact/VLaW8gwqEk1RbUkkCGGHGU). Steps S1 and S2 show nothing new but a red dot while recording.
- **What it adds that is seen:** a command "Record this session", a red dot while it runs, and a **new window, "Session"**,
  that shows the recording. It is a tool for whoever makes the app: not a page of a project, nor in the page tree.

## Objective

When the app slows down, nothing says why. `?stats` shows the last ten seconds and forgets them; the bench gives figures for
scenarios written ahead, not for what a person really does, and says how long, not where.

The recorder keeps everything a session does and how long each part took, from a key pressed to the row written, in one
place that can be read again later and compared with another. It is also what the improvement loop stands on: find the worst
point, correct it, prove the gain.

## Use cases

1. **"It stuttered just now":** the user records, works, stops. The Session window lists the slow frames, the worst first, each
   with its cause: "38 ms, of which 29 laying out texts".
2. **"This page is slow to open":** its opening is one line cut in parts: request, wait, database, sending, reading, drawing.
3. **"What costs most over an hour?"** The table of operations, sorted by total time.
4. **Before and after:** the same journey recorded on two versions, side by side, with what is better, worse, or only noise.
5. **The loop:** `pnpm session` plays the journey and prints the ten worst points; one is corrected; it is played again.
6. **Later, in Grafana:** the same recording is sent to it, without changing the app.

## Key functionality

### Recording

1. **Off by default,** and nothing leaves the PC. Started and stopped by a command (an icon in the stats overlay, a line of the
   desktop app's menu), or by `?record` in the address, which also catches the opening.
2. **What is recorded:**
   - each frame: its interval, the page's own work, and the parts of that work (layout, uploads, texts, arrows, plots);
   - each long task of the browser, with the script it names, where the browser tells;
   - each action of the person: its kind, and the time until the screen showed it;
   - each opening of a board or a page, until the preview, then until everything is drawn;
   - each request, and inside the server: the wait for the database, the reading, the writing, the formulas calculated;
   - the server's own work: the bakes, the thumbnails, the versions saved;
   - every second: memory of the page and of the server, objects loaded, on screen and changed.
3. **One thread from end to end:** a request carries the mark of the action that caused it, so a key pressed, its request
   and its write are one line that can be unfolded.
4. **Never what is written in the project:** no text, title, formula or file name. Kinds, counts, sizes and ids alone, so that
   a recording can be shown to someone.
5. **It stops by itself** after one hour or 200 MB, and says so. The last 20 recordings are kept; one can be pinned.

### The journey

6. `pnpm session` opens the example in a real window and plays the same minute each time: every page opened, a pan and a
   zoom, blocks moved, a text and a formula typed, a slider dragged, a surface turned, a thousand objects selected, undo, redo.
7. It is played three times. It prints the ten worst points, and keeps the recording.
8. `pnpm session --against <recording>` prints what changed. A difference smaller than that between the three plays is
   called noise, never a gain.

### The Session window

9. **At the top,** the figures of the session: length, frames shown and late, time to open, worst wait after an action.
10. **A timeline** of the whole session: frames, actions, requests, server, memory, one under the other. It zooms and pans
    as a board does; what is late stands out by its height, not only its colour.
11. **The slow frames,** worst first, each with its cause in words.
12. **The operations:** one line a kind, with its count, median, 95th percentile, worst and total, sorted by any of them.
13. **One line unfolded:** an action or a request, cut in its parts.
14. **Two recordings compared:** the same table with both, and the difference.

### Grafana

15. A recording is exported as OpenTelemetry files (`traces.jsonl`, `metrics.jsonl`), or sent to an address given by the person.

### For the developer and for Claude

16. `pnpm session report <recording> [--against <other>] [--json]`, which is also what `pnpm session` ends with: the session
    told in Markdown, readable alone by someone who has not seen it. The first reader of a recording is the one who corrects
    the app, a developer or a coding agent; Grafana comes after.
    - What was recorded (machine, version, commit, length, journey), the figures, then the findings in the order they were
      felt: the time lost, the cause in words, the thread cut in parts (took, and usual), how often it came back, and where to
      look in the code.
    - Short, about 150 lines whatever the session's length, with the command that gives one finding whole
      (`--finding 3`) or one operation (`--operation "db write"`): the raw files are never to be read.
    - `--json` gives the same content with stable names, for a script.
    - What was not measured is said, and what is only a guess is said to be one.
    - The same text is what the "copy" icon of the window's findings gives.

## Technical requirements and design

- **The format is OpenTelemetry's from the start:** spans, parents, names and units are its own. Traces and metrics are two
  files, as its file format asks (one kind of data a file, a JSON object a line). That file format is still "in
  development" there; the protocol it is made of (OTLP) is stable. Sending is a POST of the same JSON to `/v1/traces` and
  `/v1/metrics`, port 4318 by default.
- **No library of OpenTelemetry's in the app.** The recorder is ours: small, and out of the first script, which stands at
  439.7 KB for a limit of 442. It is fetched when a recording starts.
- **Front:** a frame is a row of numbers in columns made ahead (`Float64Array`), as `TimedRing`'s: nothing is allocated while
  a frame is drawn. The rows are sent to the server every two seconds, outside a frame. `fetch` is wrapped in one place while
  recording, which adds the `traceparent` header (W3C's), so that none of its 28 calls changes.
- **Server:** one layer over the routes makes a span a request, and gives it to the blocking thread that does the work. The
  steps inside are marked by hand in the few places that matter (the connection waited for, the transaction, the lines
  calculated, the bakes). Off, a mark is one test of a flag.
- **Kept** in a folder a recording, `sessions/<date>/`, beside the boards in development and in the app's own data for the
  desktop app. Never in the project's file.
- **The recorder's own requests** are not recorded, and the time it takes is itself a figure of the recording.
- **The Session window** is a front of its own (`/session`), loaded apart, that never slows the board.

### The files of a recording

What the recorder writes and all the rest reads, fixed first so that both are built side by side. A change of it is made here
first.

- **The folder:** `sessions/<id>/` beside the board's file (`serve --db X/y.db` gives `X/sessions/<id>/`); in the desktop app,
  `%APPDATA%\applied\sessions\<id>\`. The id is the start's date in UTC: `2026-12-23T10-15-30-123`.
- **`session.json`:** `version` (1), `id`, `started` and `ended` (ISO 8601), `stopped` (`person`, `length`, `size`, `closed`),
  `app` (`version`, `commit` when known), `place` (`browser` or `desktop`), `machine` (`cores`, `memory` in bytes, the screen's
  `rate` in Hz as measured, the window's `width` and `height`, `pixel_ratio`, `gpu`), `pinned`, `journey` (`name`, `play`, and
  `run` when given), `cost` (the recorder's own time, in ms). Written at the start and again at each sending. While it
  runs, or after a crash until the server lists it again, `ended` and `stopped` are missing.
- **`traces.jsonl`** and **`metrics.jsonl`:** OTLP in JSON, a request a line. `service.name` is `applied-web` or
  `applied-server`. Ids in hexadecimal, 64-bit integers as strings, enums as numbers, names in lowerCamelCase. An attribute in
  ms is a `doubleValue`, a count an `intValue` (a string).
- **`frames.bin`:** every frame, which would be too long as JSON. Little-endian blocks, one a sending: `SRF1`, a u32 count n,
  then columns of n values: `at` (f64, ms since the epoch), then in f32 `interval`, `work`, `layout`, `uploads`, `texts`,
  `arrows`, `plots` (ms), `draws` (a count).
  - A row is a frame from its start to the next one's: `at` is when it **ended**, `interval` its whole length, `work` our time
    spent inside it (the board's draw, and the containers laid out during an event), the parts included. A frame not drawn has a
    work of 0. No work is longer than its interval: a draw that goes past the frame's end is cut there, the rest is the next's.
  - No row for the time the window was out of sight.
- **Cut short:** a last line of a `.jsonl` that is not whole, or a last block of `frames.bin` too short, is a crash's: skip it.
- **Late:** a frame whose interval is over the lesser of 33 ms and three of the screen's refreshes (16.7 ms at 180 Hz, 33 ms at
  60 Hz). Its span goes from `at - interval` to `at`.

| Span (kind)                                      | Parent                          | Attributes of ours (`applied.`)                                                                                                       |
| ------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `action <kind>`                                  | none                            | `kind`, `objects`, `shown_ms` (the longest wait until the screen showed one of its events), `handled_ms` (the page's time on them)    |
| `open board`, `open page`                        | none, or the action             | `page`, `page_kind`, `objects`, `preview_ms`, `complete_ms`                                                                           |
| `draw`                                           | the opening                     | none: from the last answer read to all of it shown                                                                                    |
| `recorder start`                                 | `open board`                    | none: what the recorder itself added to the opening                                                                                   |
| `frame late`                                     | the action, if any              | the columns of `frames.bin`, by their names                                                                                           |
| `long task`                                      | the action, if any              | `script`, `function`, when the browser says                                                                                           |
| `page interface`, `page paint`                   | the action, if any              | none: React's work and its effects; from a frame's last callback to the page painted. In a late frame alone                           |
| `GET /v1/…` (client), the route and not its ids  | the action or open              | `wait_ms` (until the first byte); OpenTelemetry's own: `http.request.method`, `http.route`, `http.response.status_code`, `error.type` |
| `receive`, `decode`                              | the client's request            | none: the first byte to the last; the answer read by the page                                                                         |
| `GET /v1/…` (server)                             | the client's                    | OpenTelemetry's own, and `bytes_in`, `bytes_out`                                                                                      |
| `db wait`, `db read`, `db write`                 | the server's request, or a bake | `rows`, when known                                                                                                                    |
| `formulas calculate`                             | the server's request            | `lines` (those calculated, none whose result was kept)                                                                                |
| `bake chunks`, `bake preview`, `bake thumbnails` | none                            | `count`                                                                                                                               |
| `version save`                                   | the request                     | `bytes`                                                                                                                               |

- `db read` and `db write` last as long as the connection is held: a `formulas calculate` lies inside one, and is not added to it.
- What is left of an opening or of a request between its parts is the page busy with something else. It is not hidden: the
  reader calculates it, and shows it as "unaccounted".
- The kinds of an action: `move`, `resize`, `rotate`, `arrow`, `label`, `select`, `draw`, `drag`, `pan`, `zoom`, `scroll`,
  `slide`, `turn`, `click`, `type`, `nudge`, `delete`, `undo`, `redo`, `copy`, `cut`, `paste`, `shortcut`, `key`.

Metrics, every second: `applied.page.memory`, `applied.server.memory` (By), `applied.objects.loaded`, `applied.objects.shown`,
`applied.changes.waiting`, `applied.chunks.loaded` (gauges), and `applied.frame.interval` (a histogram, ms, delta: each point
holds its own second). `applied.page.memory` has no point while the browser gives the same figure again, which it does for
minutes: a figure missing, rather than a false one.

**For a script that plays a journey:** `?record&journey=<name>&play=<n>&run=<id>` (letters, digits, `-`, `_`, `.`) starts the
recording. The page then has `window.__recorder`, `{ id, stop() }`: `stop()` answers `{ id, folder }` once the last rows are
sent and every file is written whole. A change of page stays in the same recording. An example of all this is in
`packages/contracts/fixtures/session/`.

### Performance, to be measured

- Off: no figure of the baseline moves, and the first script grows by 0.5 KB at most.
- On: 0.1 ms a frame at most, no more frames dropped than off on 1 000 000 bricks, and 2 % at most on a request.
- A recording of one hour opens in the Session window in 2 s.

## Steps

| Step | What                                                                                | Shows                 | After             |
| ---- | ----------------------------------------------------------------------------------- | --------------------- | ----------------- |
| S1   | The recorder: frames, actions, requests, server, the files kept                     | The red dot           | –                 |
| S2   | `pnpm session`: the journey; the reading of a recording, its report, the comparison | Text, in the terminal | the files' format |
| S3   | The Session window                                                                  | The window            | S2, the design    |
| S4   | The export, tried with a real collector                                             | One command           | the files' format |

S1 on one side, S2 and S4 on the other, are built at the same time against "The files of a recording", then joined. The
design is drawn meanwhile.

**The improvement loop starts after S2:** it needs the figures, not the window. Its rules:

1. The journey is played, and the worst point is taken: slow, or awkward (the list made while the example was updated).
2. Its cause is found in the recording before anything is changed.
3. It is corrected, by one builder, on a branch of its own, with the tests.
4. The journey is played again. Better beyond the noise, and nothing worse: it is proposed to the user, with both figures.
   Otherwise it is given up, and said so.
5. The user decides each merge. The loop ends when they say so, or when three turns in a row gain nothing.

## Tests and benchmark

- **Unit:** the columns, the wrap of `fetch`, the parts of a frame adding up, the comparison against made-up noise.
- **Server:** a request's spans hold together under several at once; nothing of the project's texts is in a recording (a test
  looks for words typed on purpose in all that is written).
- **E2E:** a recording started, a block moved, stopped: the move, its request and its write are one thread.
- **Export:** the files are read by OpenTelemetry's own collector without an error.
- **Bench:** the baseline with the recorder off, and one scenario with it on.

## Acceptance criteria

1. A slowness put in on purpose (50 ms in the texts' layout, then 200 ms in a write) is named as the first point, with its cause.
2. The same version played against itself says "nothing changed".
3. The figures of "Performance" hold.

## Out of scope

- Statistics sent to us, or to anyone, about how people use the app.
- An alarm, a figure followed over weeks, several PCs in one view: Grafana does it, by the export.
- The person's own time spent on a page or a task ("time tracking"): another feature, if wanted.
- Dashboards made by the person on a whiteboard: the plots do them already, and the example shows one.

## As built

### S1, the recorder (2026-12-23)

**Where:** `apps/web/src/session/` (`probe.ts` alone is in the first script; `recorder.ts` and the rest are fetched when a
recording starts), `crates/applied-server/src/trace.rs` (spans and marks), `sessions.rs` (folders and files),
`session_routes.rs` (routes, and the layer that times the others).

**Decided while building:**

- **A `traceparent` names the thread, and the server answers with the route** (`x-applied-route`), so that both spans have the same
  name and no address is ever kept.
- **A request's times are the browser's own** (its resource timing), and so are those by which the two clocks are compared.
  Measured by the page, they were late by all its thread was busy: up to 28 ms on a page slowed on purpose. Now a server's
  span lies inside its client's to 0.03 ms.
- **One recording at a time a server:** another started ends the first (`closed`). A page that says nothing for 90 s, or that
  closes, ends its own.
- **What is sent twice is written once:** each sending has a number.
- **Long tasks:** the browser names the recorder's file for the code that goes on after a `fetch`, since it is wrapped. No script is
  written then. A script that is not the app's is `other`.
- **The recorder adds to an opening** its start and its code: about 15 ms (361 ms for 346), shown as `recorder start`.

**Measured** (Edge, 180 Hz, two other sessions building on the same PC):

| What                                                   | Limit            | Measured                                                                    |
| ------------------------------------------------------ | ---------------- | --------------------------------------------------------------------------- |
| First script, off                                      | +0.5 KB          | +0.3 KB (440.0 KB)                                                          |
| A frame's draw, off, against dev                       | nothing moves    | no difference past the 0.1 ms the overlay shows                             |
| On, a frame                                            | 0.1 ms           | 0.01 ms                                                                     |
| On, frames over 33 ms, 1 000 000 bricks panned, zoomed | no more than off | 0, as off (5 plays of 1 000 frames each)                                    |
| On, a request                                          | 2 %              | about 0.01 ms: within the noise from 1 ms on, 8 % of the shortest (0.18 ms) |

**Two slownesses put in on purpose,** then taken out: 50 ms in the texts' layout is found in `texts` (47 to 51 ms) of each frame
late under the move; 200 ms in the changes' write is found in its `db write` (261 ms, for about 65 without), three spans under the same move.

**Known limit:** a `find a value` is one `formulas calculate`, without its `lines`.

## Open questions

1. **Is it in the app given to others?** **Recommended:** yes, off, in the desktop app's menu: a person whose app is slow can
   send a recording that holds nothing of their work.
2. **The times of development too** (checks, builds, tests, the agents' work)? **Recommended:** later, in the same window: they
   are written in the same format, but they are another subject.
3. **The window now, or after the first turns of the loop?** **Recommended:** S1 and S2, then the loop starts while the window
   is drawn and built beside it.

## Validation

Approved by the user on 2026-12-23 ("implemente tout et le plus possible en parallele"), with the recommended answers to
the three open questions.

## As built: the journey, the report and the export (S2, S4)

- **Where:** the reading, the figures, the points, the comparison, the report and OpenTelemetry's rules are in
  `packages/contracts/src/session.*.ts`, with no I/O, for the terminal and the window alike. `scripts/session.mjs` is the
  command, `apps/e2e/session/example.journey.ts` the journey.
- **The journey** is played on three copies of one project, made and baked before anything is recorded: the example, a page of a
  thousand objects and an empty one. The pages are read from the board, so that a page added to the example is opened too; two
  recordings whose journeys differ are said not to be the same. About 55 s a play.
- **The worst points are ranked by the time the person lost,** in ms added up over a play, the middle play's:
  - a late frame loses what goes past one image of the screen;
  - a wait loses what goes past its limit: 100 ms after an action, 1 s for a page. The late frames inside it are taken out, so
    that nothing is counted twice;
  - a request over 200 ms that goes on after the screen showed the action (a save) loses what goes past 100 ms, for half;
  - the server's own work, and the requests nobody asked for: the same, for a twentieth;
  - what the recorder itself took is left out, and said apart.

  So what was felt comes before the same time unfelt, and a long bake after both, but a save of a second is not hidden under one
  stutter. The limits are in one place (`LIMITS`, `session.figures.ts`).

- **A cause** gives each instant once, to the last thing begun that still ran (the write, not the request around it), so that its
  parts add up to the whole. What nothing explains is said "unaccounted for".
- **Noise:** a change is told when the worst play of one side is better than the best of the other, when chance would give
  one like it less than once in twenty comparisons, all figures together (a moderated t-test, Holm's method), and when it is over
  5 %. Drawn 300 times on made-up sessions of three plays a side, a write 20 % slower, times shaking by 10 % inside a play:

  | From a play to another     | Said changed, wrongly | 20 % seen | 50 % seen |
  | -------------------------- | --------------------- | --------- | --------- |
  | 2 % (the write itself 1 %) | 2 %                   | 95 %      | 100 %     |
  | 4 % (2 %)                  | 4 %                   | 67 %      | 100 %     |
  | 6 % (3 %)                  | 4 %                   | 26 %      | 100 %     |
  | 10 % (5 %)                 | 6 %                   | 2 %       | 85 %      |

  When nothing changed, the report says how large a change would have been told. With one play a side, only a large one is.

- **Export:** without `--to`, `traces.jsonl` and `metrics.jsonl` are written in `<recording>/otlp`, checked against the rules of
  OTLP's JSON. `frames.bin` becomes, a point a second, `applied.frame.worst` (the longest frame and the most each part
  took), `applied.frame.time` (the same added up, whose rate says how busy the page is), `applied.frame.count` and
  `applied.frame.late`. With `--to http://localhost:4318`, the same is sent, a megabyte a request.
- **Warmed first:** each board is opened once, and every page of the first, before anything is recorded. Without it the
  first play paid alone for the browser's start: opened in 2.0 to 2.1 s against 0.5 to 0.8 s for the others, and 41 late
  frames against 18 to 29. With it, 0.7 to 0.8 s.
- **One play alone:** `pnpm session report <recording>` tells the whole run of a play; `--alone` that play only, as the
  Session window shows it, so that a finding has the same number in both.
- **Measured:** the journey played three times, then three times again on the same code, twice over: "nothing changed" both
  times, over 156 and 178 figures. How much is seen depends on what else the PC does: the middle figure would have been
  told from 36 % on when it was calm, from 148 % when another build slowed the disk's writes from 62 to 163 ms for half of the
  plays. The report says it each time: when it is large, play again. An hour at 180 Hz with 4 000 drags and 4 000 late
  frames is told in 0.6 s. The recorder's own session with 50 ms put in the texts and 250 ms in a write is told with both
  causes.
- **Not yet:** tried with a real OpenTelemetry Collector.

## As built: the Session window (S3, 2026-12-23)

- **Where:** `apps/web/src/session-window/`, at `/session`, a page of its own (`session.html`) with its own build
  (`vite.session.config.ts`): the board's first script holds nothing of it. What reads, ranks and says is
  `session.*.ts`; the window draws it. A worker reads the files (`read.worker.ts`), another counts the slow things when a
  recording stops. `lanes.ts` finds what a stretch holds by halves and by peaks kept ahead, never by going over the session.
- **Opened from** the project's menu, the stats overlay, and what is said when a recording stops ("Recorded, 0:06. 4 things
  were slow. Open"). In the desktop app it is a second window, one at most, closed with the project (`main.rs`).
- **The command's key is Ctrl+Alt+S,** not the drawing's Ctrl+Alt+R, which shows the rulers. The command is in the menu in a
  browser too, no longer in the desktop app alone.
- **The red dot** is in the top bar, ringed, with the time elapsed; over the board where there is no bar.
- **The server** gives a recording's four files, and nothing else of its folder, at `GET /v1/sessions/{id}/{file}`.
- **What is shown is in the address** (recording, view, finding, the two compared): a reload gives it again.
- **Differences from the drawing:**
  - the list of recordings was not drawn: it opens under its button, each with a pin and a bin, the bin asking in its row as
    a version's does;
  - a number is the one the report gives, so that `--finding 3` is the 3 of the window. The group that holds the first is on top:
    most often "Felt", but a save of a second can come before a stutter;
  - the causes are said in the report's words, and what nothing explains has its own line;
  - a cause that is a wait for the database shows the read or the write that held it meanwhile: for a write, a write, since
    several connections read at once;
  - twelve lines of a thread are shown, the longest of each name; the others at a press;
  - "Export" copies the whole report, or the command that exports: the window writes no file.
- **Measured** on this PC, two other builds running, the server and the front as released:

  | What                                                             | Asked      | Measured                                 |
  | ---------------------------------------------------------------- | ---------- | ---------------------------------------- |
  | An hour opened, cold: 215 000 frames at 60 Hz, 641 613 at 180 Hz | 2 s        | 0.87 to 0.89 s, 1.35 to 1.39 s (5 times) |
  | Its timeline zoomed and dragged, at 60 Hz                        | each frame | none missed: 16.8 ms at worst            |
  | The same with the screen's limit taken off                       | –          | 95 % of the frames under 0.3 ms          |
  | The board's first script                                         | 442 KB     | 440.04 KB, for 440.00 before             |
  | The least contrast of a text                                     | 4.5        | 5.3                                      |

- **A slowness put in on purpose,** then taken out: 870 ms in the read of the board's description. The first finding is "The
  board was slow to open, 1.33 s waiting for the database", unfolded to the `db wait` and to the `db read` of 873 ms that
  held it.

## As built: the loop's second lap, the waits for the database (2026-12-23)

**What held it.** A recording said how long a request waited, not for whom: a bake's own waits and writes were not recorded. They
are now steps of the bake (`Mark::around`). Each wait over 10 ms was then set beside what held the connection meanwhile:

- **Readings wait for a reading.** There was one connection to read with, and `GET /v1/board` held it 90 to 1 400 ms. The bakes never
  held it: they have their own.
- **Changes wait for `POST /v1/blocks`,** the formulas' writes: another branch (`fix/formula-writes`).
- **A bake holds the writer 1 to 4 ms, but up to 150 ms on a busy disk.** Part of that is SQLite copying its log into the file at the
  end of whichever write brings it to 1 000 pages.

**What changed:**

- Four connections read (`readers.rs`): a reading waits only when all are held.
- The plots, 10 to 30 ms each, are kept from one description to the next as long as the lines are the same: with the lines, as all
  that is said of them (`Engine::result`, `App::engine`).
- The log is copied by the baker after its bakes, off the writer (`db::settle_log`). The writer does it itself past 64 MB.
- The thumbnails cost a tenth of what they did, and those that show no change are not painted: `page-thumbs.md`, "As built".

No table, column or file format changed.

**Measured,** the journey played three times a side, twice, in turn, two other builders at work (before, then after):

| A play, of six                             | Before                | After              |
| ------------------------------------------ | --------------------- | ------------------ |
| Readings and trials that waited over 10 ms | 2 to 4, 89 ms at most | none               |
| Changes behind `POST /v1/blocks`           | one, 108 to 422 ms    | one, 137 to 416 ms |
| `bake thumbnails`, 7 of them, added up     | 1.4 to 1.8 s          | 0.14 to 0.64 s     |
| `GET /v1/board`, added up                  | 0.44 to 0.90 s        | 0.11 to 0.25 s     |

The changes themselves are no quicker: 103 ms at the middle on both servers, asked in turn on one board. All the lines are calculated again for each
text written.

## As built: the loop's sixth lap, the frames late while a page opens (2026-12-23)

**Why,** by the browser's own profile of the same tour, frame by frame:

- **The GPU programs.** The driver compiled them ahead on its own threads, but PixiJS's own of each was still made in the frame that
  drew it first, 2 to 9 ms each: 45 of the 50 ms of "The presentation", 28 of "Fills, strokes and effects".
- **The surfaces' triangles,** calculated in the frame that shows them: 43 of the 72 ms of "Plots", 20 to 30 of "Test flights".
- **The variables pages:** React, then the browser's layout that measures their rows, 17 to 39 ms. Not corrected.
- **The board's first frames:** PixiJS's texts of the page cards, React, the panels' code. Not corrected: the panels' code fetched 100 ms
  later gained nothing beyond the noise, and made the project's menu late.

**What changed:**

- PixiJS's own programs are made once the board is open, one a task, and those a page waits for draw together: it does not show in
  pieces (`board-programs.ts`). Made while the board opened, they cost it 90 to 110 ms: they wait for its end.
- The triangles take a third to a half of the time, the same to the bit (`surface-mesh.ts`), and those of the pages not shown yet are made
  while the page has nothing to do, 12 surfaces at most, about a megabyte each (`BoardSurfaces.prepare`).
- The recorder names two parts of what was "unaccounted for": the interface (`page interface`) and the browser's own layout and paint
  (`page paint`). Only in a late frame, from 2 ms on. Nothing is asked of the app: off, it costs nothing.

**Measured,** the journey played three times a side, in turn, another builder at work:

| A play                              | Before           | After            |
| ----------------------------------- | ---------------- | ---------------- |
| Lost while pages open               | 245, 273, 273 ms | 101, 106, 123 ms |
| Worst frame after the first picture | 72, 72, 72 ms    | 39, 39, 39 ms    |
| Lost on the board after it          | 139, 156, 139 ms | 106, 128, 106 ms |
| First picture                       | 253, 246, 239 ms | 246, 241, 242 ms |
| All of the board                    | 492, 502, 484 ms | 468, 480, 470 ms |

First script: 440.6 KB, then 441.0.
