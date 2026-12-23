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

- **`session.json`:** `version` (1), `id`, `started` and `ended` (ISO 8601), `stopped` (`person`, `length`, `size`, `closed`),
  `app` (version, commit when known), `place` (`browser` or `desktop`), `machine` (cores, memory, screen's rate, window's size,
  pixel ratio, GPU's name), `pinned`, `journey` (its name and play, when it is one), `cost` (the recorder's own time, in ms).
- **`traces.jsonl`** and **`metrics.jsonl`:** OTLP in JSON, a request a line. `service.name` is `applied-web` or
  `applied-server`. Ids in hexadecimal, 64-bit integers as strings, enums as numbers, names in lowerCamelCase.
- **`frames.bin`:** every frame, which would be too long as JSON. Little-endian blocks, one a sending: `SRF1`, a u32 count n,
  then columns of n values: `at` (f64, ms since the epoch), then in f32 `interval`, `work`, `layout`, `uploads`, `texts`,
  `arrows`, `plots` (ms), `draws` (a count). A frame not drawn has a work of 0.

| Span (kind)                                      | Parent               | Attributes of ours (`applied.`)                             |
| ------------------------------------------------ | -------------------- | ----------------------------------------------------------- |
| `action <kind>`                                  | none                 | `kind`, `objects`, `shown_ms` (until the screen showed it)  |
| `open board`, `open page`                        | none, or the action  | `page`, `page_kind`, `objects`, `preview_ms`, `complete_ms` |
| `frame late` (over 33 ms, or 3 of the screen's)  | the action, if any   | the parts of `frames.bin`                                   |
| `long task`                                      | the action, if any   | `script`, `function`, when the browser says                 |
| `GET /v1/…` (client), the route and not its ids  | the action or open   | OpenTelemetry's own: `http.request.method`, `http.route`, … |
| `GET /v1/…` (server)                             | the client's         | the same, and `bytes_in`, `bytes_out`                       |
| `db wait`, `db read`, `db write`                 | the server's request | `rows`, when known                                          |
| `formulas calculate`                             | the server's request | `lines`                                                     |
| `bake chunks`, `bake preview`, `bake thumbnails` | none                 | `count`                                                     |
| `version save`                                   | the request          | `bytes`                                                     |

Metrics, every second: `applied.page.memory`, `applied.server.memory` (By), `applied.objects.loaded`, `applied.objects.shown`,
`applied.changes.waiting`, `applied.chunks.loaded` (gauges), and `applied.frame.interval` (a histogram, ms).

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
- **Not yet:** tried with a real OpenTelemetry Collector.
