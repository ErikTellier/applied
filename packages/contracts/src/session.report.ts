// A session told to the one who will correct the app, a developer or a coding agent (docs/specs/
// session-recorder.md, item 16): what was recorded, its figures, then its findings in the order they were
// felt, each with its cause, its thread cut in parts beside what they usually take, and where to look in the
// code. Short whatever the session's length: the whole of one finding is asked for apart. The same content is
// given as data (`reportOf`) and as Markdown (`reportMarkdown`), for the terminal, a script, and the "copy"
// of the Session window. No I/O here.
//
// What was not measured is said, and what is only a guess too: a report believed too much sends its reader
// to the wrong place.
import { compareRecordings, type Change, type Comparison } from './session.compare.js';
import {
  FRAME_PARTS,
  UNACCOUNTED,
  byTrace,
  causeWords,
  median,
  ms,
  operations,
  recorderTime,
  sessionFigures,
  unfold,
  waitOf,
  type Operation,
  type SessionFigures,
  type Unfolded,
} from './session.figures.js';
import { worstPoints, type Point } from './session.points.js';
import type { Recording, SessionInfo, Span } from './session.recording.js';
import { isMark, sourceOf, type Source } from './session.sources.js';

// How much of each is said when nothing is asked for apart
const FINDINGS = 10;
const OPERATIONS = 12;
const CHANGES = 12;
const THREAD_LINES = 6;
// The lines of one thread, asked for apart
const WHOLE_THREAD_LINES = 60;
// Of a thread's lines, those shorter than this share of it are left out of the short form
const WORTH_SAYING = 0.03;
// The parts of a cause whose code is worth a look
const WORTH_LOOKING = 0.1;
// From how much of its time a finding's cause is said unknown
const UNKNOWN_SHARE = 0.5;

/**
 * ThreadLine
 *
 * Usage:  a part of a finding's longest time.
 * Fields: name; service ('' for a part of a frame); after (ms from the thread's start); depth (how far under
 *         the first); took, usual (ms; usual: the middle one of those in the same place); source
 */
export interface ThreadLine {
  name: string;
  service: string;
  after: number;
  depth: number;
  took: number;
  usual: number;
  source: Source | undefined;
}

/**
 * Finding
 *
 * Usage:  one thing to correct, all that is known of it.
 * Fields: those of a Point (its cause aside); number (its rank, 1 for the first); cause (in words); parts (of
 *         the cause, ms); doubts (what in it is a guess); thread; sources (where to look, the likeliest
 *         first)
 */
export interface Finding extends Omit<Point, 'cause'> {
  number: number;
  cause: string;
  parts: Point['cause']['parts'];
  doubts: string[];
  thread: ThreadLine[];
  sources: Source[];
}

/**
 * Report
 *
 * Usage:  a session told, or a journey played several times.
 * Fields: session (what the first recording says of itself); recordings (their ids); figures (a play's, the
 *         middle one of each); findings; operations (of all the plays); unmeasured (in sentences);
 *         comparison (with an earlier version, when asked)
 */
export interface Report {
  session: SessionInfo;
  recordings: string[];
  figures: SessionFigures;
  findings: Finding[];
  operations: (Operation & { source: Source | undefined })[];
  unmeasured: string[];
  comparison: Comparison | undefined;
}

const lengthOf = (span: Span): number =>
  /^(action|open) /u.test(span.name) ? waitOf(span) : span.duration;

/**
 * reportOf
 *
 * Args:    plays: a recording, or the plays of a journey; against: the plays of an earlier version
 * Returns: the report; throws a RangeError without any recording
 */
export function reportOf(plays: Recording[], against?: Recording[]): Report {
  const [first] = plays;

  if (first === undefined) {
    throw new RangeError('A report needs a recording.');
  }

  const spans = plays.flatMap((play) => play.spans);
  const traces = plays.map(byTrace);
  const usual = usualTimes(traces);
  // An hour has more frames than can be put in order again for each finding
  const rows = plays.map(() => new Map<FrameColumn, number>());
  const usualRow = (play: number, name: FrameColumn): number => {
    const known = rows[play]?.get(name);

    if (known !== undefined) {
      return known;
    }

    const { frames } = plays[play] ?? first;
    const middle = median(frames[name].filter((_, i) => Number(frames.work[i]) > 0));
    rows[play]?.set(name, middle);
    return middle;
  };

  return {
    session: first.info,
    recordings: plays.map((play) => play.info.id),
    figures: middleFigures(plays.map(sessionFigures)),
    findings: worstPoints(plays).map((point, i) => {
      const { cause, ...rest } = point;
      const thread =
        point.kind === 'frames'
          ? frameThread(plays, point, usualRow)
          : spanThread(traces[point.example.play]?.get(point.example.trace) ?? [], usual);
      const made = [
        ...cause.parts.filter((part) => part.ms > cause.total * WORTH_LOOKING),
        ...(point.kind === 'frames' ? [] : [...thread].sort((a, b) => b.took - a.took)),
      ];
      // A request that is a point is itself where to look first, before what it called
      const own = sourceOf(point.key.replace(/^(behind|background) /u, '')) ?? [];
      const sources = [own]
        .flat()
        .concat(
          made.flatMap((part) =>
            'made' in part ? (sourceOf(part.made ?? '') ?? []) : (part.source ?? []),
          ),
        );

      return {
        ...rest,
        number: i + 1,
        cause: causeWords(cause),
        parts: cause.parts,
        doubts: doubtsOf(point),
        thread,
        sources: sources
          .filter((source, at) => sources.indexOf(source) === at)
          .sort((a, b) => Number(isMark(a)) - Number(isMark(b)))
          .slice(0, 3),
      };
    }),
    operations: operations({ ...first, spans }).map((one) => ({
      ...one,
      source: sourceOf(one.name),
    })),
    unmeasured: unmeasured(plays),
    comparison: against && compareRecordings(against, plays),
  };
}

// The lines of a thread, each with its place: its name after those of all it is under. The usual time of a
// write is that of the writes of the same request, not of all the writes there are
function placedLines(spans: Span[]): (Unfolded & { place: string })[] {
  const over: string[] = [];

  return unfold(spans).map((line) => {
    over.length = line.depth;
    over.push(`${line.span.service} ${line.span.name}`);
    return { ...line, place: over.join(' > ') };
  });
}

function usualTimes(traces: Map<string, Span[]>[]): Map<string, number> {
  const times = new Map<string, number[]>();

  for (const { place, span } of traces.flatMap((play) => [...play.values()].flatMap(placedLines))) {
    const same = times.get(place);

    if (same) {
      same.push(lengthOf(span));
    } else {
      times.set(place, [lengthOf(span)]);
    }
  }

  return new Map([...times].map(([key, all]) => [key, median(all)]));
}

function spanThread(spans: Span[], usual: Map<string, number>): ThreadLine[] {
  return placedLines(spans).map(({ span, after, depth, place }) => ({
    name: span.name,
    service: span.service,
    after,
    depth,
    took: lengthOf(span),
    usual: Number(usual.get(place)),
    source: sourceOf(span.name),
  }));
}

// A late frame has no thread: its columns, beside those of the frames that drew something
type FrameColumn = 'interval' | 'work' | (typeof FRAME_PARTS)[number];

function frameThread(
  plays: Recording[],
  { example }: Point,
  usualRow: (play: number, name: FrameColumn) => number,
): ThreadLine[] {
  return plays.slice(example.play, example.play + 1).flatMap(({ frames }) => {
    const row = frames.at.indexOf(example.at);

    return (['interval', 'work', ...FRAME_PARTS] as const).map((name) => ({
      name,
      service: '',
      after: 0,
      depth: name === 'interval' ? 0 : name === 'work' ? 1 : 2,
      took: Number(frames[name][row]),
      usual: usualRow(example.play, name),
      source: sourceOf(name),
    }));
  });
}

function doubtsOf({ kind, cause }: Point): string[] {
  const doubts: string[] = [];
  const unknown = cause.parts.find((part) => part.what === UNACCOUNTED);

  if (unknown && unknown.ms > cause.total * UNKNOWN_SHARE) {
    doubts.push('most of this time is not explained by anything recorded');
  }

  if (kind === 'frames') {
    doubts.push('what the person was doing is matched by the time alone');
  }

  return doubts;
}

function unmeasured(plays: Recording[]): string[] {
  const said = [
    "The graphics card's own time is not measured: a frame late with little work may come from it.",
  ];

  plays.forEach((play, i) => {
    const { info, frames, spans, cut } = play;
    const which = plays.length > 1 ? `Play ${String(i + 1)}: ` : '';
    const covered = frames.interval.reduce((sum, interval) => sum + interval, 0);
    const missing = info.ended - info.started - covered;

    if (frames.count === 0) {
      said.push(`${which}no frame was recorded, so nothing is said of the stutters.`);
    } else if (missing > (info.ended - info.started) * 0.05) {
      said.push(`${which}${seconds(missing)} have no frame (a hidden window, or lost).`);
    }

    if (recorderTime(play) > 0) {
      said.push(
        `${which}the recorder itself held the page ${ms(recorderTime(play))} ms, left out of the findings.`,
      );
    }

    if (spans.length === 0) {
      said.push(`${which}no action nor request was recorded.`);
    }

    if (cut.lines + cut.blocks > 0 || cut.session) {
      const parts = [
        cut.session ? 'session.json cannot be read' : '',
        cut.lines > 0 ? `${String(cut.lines)} lines of traces or metrics` : '',
        cut.blocks > 0 ? 'the last frames' : '',
      ].filter((part) => part !== '');
      said.push(`${which}the files are cut, and this is left out: ${parts.join(', ')}.`);
    } else if (info.stopped === '') {
      said.push(
        `${which}the recording was never stopped (a crash, or it still runs): its end may be missing.`,
      );
    }
  });

  return said;
}

// The figures of the middle play, each on its own
function middleFigures(all: SessionFigures[]): SessionFigures {
  const middle = (read: (figures: SessionFigures) => number | undefined): number =>
    median(all.flatMap((figures) => read(figures) ?? []));
  const some = (read: (figures: SessionFigures) => number | undefined): number | undefined =>
    all.some((figures) => read(figures) !== undefined) ? middle(read) : undefined;
  const worst = all.flatMap((figures) => figures.worst ?? []).sort((a, b) => a.wait - b.wait);

  return {
    length: middle((figures) => figures.length),
    frames: middle((figures) => figures.frames),
    drawn: middle((figures) => figures.drawn),
    late: middle((figures) => figures.late),
    interval: middle((figures) => figures.interval),
    p95: middle((figures) => figures.p95),
    open: some((figures) => figures.open),
    worst: worst[Math.floor(worst.length / 2)],
    cost: some((figures) => figures.cost),
  };
}

const seconds = (time: number): string => `${(time / 1000).toFixed(1)} s`;
const code = ({ file, name }: Source): string => `\`${file}\` (\`${name}\`)`;
const row = (cells: string[]): string =>
  `| ${cells.map((cell) => cell.replaceAll('|', '\\|')).join(' | ')} |`;
const table = (heads: string[], rows: string[][]): string[] => [
  row(heads),
  row(heads.map(() => '---')),
  ...rows.map(row),
];

/**
 * Asked
 *
 * Usage:  what of a report is written.
 * Fields: finding (the number of one, told whole); operation (the name of one, told whole); command (how the
 *         reader asks for more: "pnpm session report <recording>")
 */
export interface Asked {
  finding?: number | undefined;
  operation?: string | undefined;
  command: string;
}

/**
 * reportMarkdown
 *
 * Args:    report; asked: what of it
 * Returns: it in Markdown: all of it in short, or one finding or one operation whole. Throws a RangeError for
 *          a finding or an operation that does not exist, its message saying which do.
 */
export function reportMarkdown(report: Report, asked: Asked): string {
  if (asked.finding !== undefined) {
    const finding = report.findings[asked.finding - 1];

    if (finding === undefined) {
      throw new RangeError(
        `No finding ${String(asked.finding)}: there are ${String(report.findings.length)}.`,
      );
    }

    return wholeFinding(finding, report).join('\n');
  }

  if (asked.operation !== undefined) {
    return wholeOperation(report, asked.operation).join('\n');
  }

  const all = report.operations.length;
  const kept =
    all > OPERATIONS
      ? `the ${String(OPERATIONS)} of the ${String(all)} that take the most time in all`
      : 'those that take the most time in all first';

  return [
    ...head(report),
    ...(report.comparison ? compared(report.comparison) : []),
    ...found(report, asked.command),
    '## Operations',
    '',
    ...table(
      ['Operation', 'Where', 'Times', 'Median', '95 %', 'Worst', 'Total'],
      report.operations.slice(0, OPERATIONS).map(operationCells),
    ),
    '',
    `In ms, ${kept}. One of them whole: \`${asked.command} --operation "<its name>"\`.`,
    '',
    '## Not measured, or not sure',
    '',
    ...report.unmeasured.map((line) => `- ${line.charAt(0).toUpperCase()}${line.slice(1)}`),
    '- A cause is what ran during the time lost, not a proof: confirm it in the code before a change.',
    '',
  ].join('\n');
}

const operationCells = (one: Operation): string[] => [
  one.name,
  one.service.replace('applied-', ''),
  String(one.count),
  ms(one.median),
  ms(one.p95),
  ms(one.worst),
  ms(one.total),
];

function head({ session, recordings, figures }: Report): string[] {
  const { machine, app, journey } = session;
  const said = (key: string, unit = ''): string =>
    machine[key] === undefined ? '?' : `${String(machine[key])}${unit}`;
  const gigabytes = Number(machine['memory']) / 2 ** 30;
  const played =
    journey === undefined
      ? 'a session of a person'
      : `the journey "${journey.name}", ${String(recordings.length)} play(s); each figure is the middle play's`;

  return [
    '# Session report',
    '',
    `- **Recorded:** ${new Date(session.started).toISOString()}, ${played}`,
    `- **App:** applied ${app.version || '?'}, commit ${app.commit || 'unknown'}, ${session.place || 'place unknown'}`,
    `- **Machine:** ${said('cores')} cores, ${gigabytes > 0 ? gigabytes.toFixed(0) : '?'} GB, ${said('gpu')}, screen at ${said('rate', ' Hz')}, window ${said('width')} x ${said('height')}`,
    `- **Recordings:** ${recordings.join(', ')}`,
    '',
    '## Figures',
    '',
    `- **Length:** ${seconds(figures.length)}`,
    `- **Frames:** ${figures.frames.toFixed(0)}, of which ${figures.late.toFixed(0)} late; an interval of ${ms(figures.interval)} ms, 95 % under ${ms(figures.p95)} ms`,
    `- **First opening, until everything is drawn:** ${figures.open === undefined ? 'not recorded' : `${ms(figures.open)} ms`}`,
    `- **Longest wait after an action:** ${figures.worst ? `${ms(figures.worst.wait)} ms, after "${figures.worst.action}"` : 'not recorded'}`,
    `- **The recorder's own time:** ${figures.cost === undefined ? 'not recorded' : `${ms(figures.cost)} ms`}`,
    '',
  ];
}

const VERDICTS = { better: 'better', worse: 'WORSE', new: 'new', gone: 'gone', same: 'noise' };
const inMs = (value: number): string => `${ms(value)} ms`;
const AMOUNTS: Record<Change['kind'], (value: number) => string> = {
  time: inMs,
  lost: inMs,
  count: (value) => value.toFixed(0),
  size: (value) => `${(value / 2 ** 20).toFixed(0)} MB`,
};
const amount = (value: number | undefined, kind: Change['kind']): string =>
  value === undefined ? '-' : AMOUNTS[kind](value);
const percent = (share: number): string =>
  Number.isFinite(share) ? `${share > 0 ? '+' : ''}${(share * 100).toFixed(0)} %` : 'from none';

function compared({ changes, changed, guessed, steps, machine }: Comparison): string[] {
  const told = changes.filter((change) => change.verdict !== 'same');
  const same = changes.length - told.length;
  const lines = ['## Against the other recording', ''];

  if (machine.length > 0) {
    lines.push(
      `Not the same machine, nor the same window (${machine.join(', ')}): a difference may come from that.`,
      '',
    );
  }

  if (steps.before !== steps.after) {
    lines.push(
      `Not the same journey: ${steps.before.toFixed(0)} actions and openings before, ${steps.after.toFixed(0)} after. How many there are of each thing cannot be compared.`,
      '',
    );
  }

  if (guessed) {
    lines.push(
      'One play on each side: the noise is assumed, not measured, and only large changes are told.',
      '',
    );
  }

  lines.push(
    changed
      ? `**Changed beyond the noise:** ${String(told.length)} figures. The ${String(same)} others are within it.`
      : `**Nothing changed:** the ${String(same)} figures compared are within the noise. A change under ${ms(100 * median(changes.map((change) => change.noise)))} % would not have been told, for the middle one of them.`,
    '',
  );

  if (told.length > 0) {
    lines.push(
      ...table(
        ['Verdict', 'Figure', 'Before', 'After', 'Change', 'Noise'],
        told
          .slice(0, CHANGES)
          .map(({ verdict, name, kind, before, after, ratio, noise }) => [
            VERDICTS[verdict],
            name,
            amount(before, kind),
            amount(after, kind),
            before === undefined || after === undefined ? '-' : percent(ratio),
            noise === 0 ? '-' : `${(noise * 100).toFixed(0)} %`,
          ]),
      ),
      '',
    );
  }

  return lines;
}

function found({ findings, recordings }: Report, command: string): string[] {
  const lines = ['## Findings, what was felt most first', ''];
  const spread = recordings.length > 1;

  if (findings.length === 0) {
    return [...lines, 'Nothing was too long: no late frame, no wait past its limit.', ''];
  }

  for (const finding of findings.slice(0, FINDINGS)) {
    lines.push(...shortFinding(finding, spread), '');
  }

  lines.push(
    findings.length > FINDINGS
      ? `${String(findings.length - FINDINGS)} smaller ones are left out. `
      : '',
    `"Lost" is the time past what goes unnoticed, added up over a play; half counted for what goes on unseen after an action, a twentieth for the background. One finding whole: \`${command} --finding <number>\`.`,
    '',
  );

  return lines.filter((line, i) => line !== '' || lines[i - 1] !== '');
}

function title({ number, name, lost, least, most }: Finding, spread: boolean): string {
  const between = spread ? ` (${ms(least)} to ${ms(most)} from a play to another)` : '';
  return `${String(number)}. ${name}: ${ms(lost)} ms lost${between}`;
}

function shortFinding(finding: Finding, spread: boolean): string[] {
  const { thread, count, of, worst, usual, cause, doubts, sources, kind } = finding;
  const least = worst * WORTH_SAYING;
  const parts = thread
    .filter((line) => line.took > least)
    .slice(0, THREAD_LINES)
    .map((line) => `${line.name} ${ms(line.took)} (${ms(line.usual)})`);
  const times =
    kind === 'frames' ? `${String(count)} times` : `${String(count)} times out of ${String(of)}`;

  return [
    `### ${title(finding, spread)}`,
    '',
    `- **Cause, its worst time:** ${cause}`,
    `- **Came back:** ${times} a play; usually ${ms(usual)} ms`,
    ...(parts.length > 0 ? [`- **Thread, took (usual) ms:** ${parts.join(' > ')}`] : []),
    `- **Where to look:** ${sources.length > 0 ? sources.map(code).join(', ') : 'nothing recorded leads to the code'}`,
    ...(doubts.length > 0 ? [`- **A guess:** ${doubts.join('; ')}`] : []),
  ];
}

function wholeFinding(finding: Finding, { recordings }: Report): string[] {
  const { thread, example, parts } = finding;

  return [
    ...shortFinding({ ...finding, thread: [] }, recordings.length > 1),
    `- **Example:** ${String(recordings[example.play])}, at ${new Date(example.at).toISOString()}${example.trace === '' ? '' : `, trace ${example.trace}`}`,
    '',
    'What its worst time went to:',
    '',
    ...table(
      ['Part', 'ms', 'Where'],
      parts.map((part) => [part.what, ms(part.ms), codeOr(sourceOf(part.made ?? ''))]),
    ),
    '',
    'Its thread:',
    '',
    ...table(
      ['Part', 'In', 'After ms', 'Took', 'Usual', 'Where'],
      thread
        .slice(0, WHOLE_THREAD_LINES)
        .map((line) => [
          `${'- '.repeat(line.depth)}${line.name}`,
          line.service.replace('applied-', '') || 'page',
          ms(line.after),
          ms(line.took),
          ms(line.usual),
          codeOr(line.source),
        ]),
    ),
    ...(thread.length > WHOLE_THREAD_LINES
      ? ['', `${String(thread.length - WHOLE_THREAD_LINES)} more lines are left out.`]
      : []),
    '',
  ];
}

const codeOr = (source: Source | undefined): string => (source ? code(source) : '-');

function wholeOperation({ operations: all, findings }: Report, name: string): string[] {
  const mine = all.filter((one) => one.name === name);

  if (mine.length === 0) {
    throw new RangeError(
      `No operation "${name}". There are: ${all.map((one) => one.name).join(', ')}.`,
    );
  }

  const within = findings.filter((finding) => finding.thread.some((line) => line.name === name));

  return [
    `# ${name}`,
    '',
    ...table(
      ['Operation', 'Where', 'Times', 'Median', '95 %', 'Worst', 'Total'],
      mine.map(operationCells),
    ),
    '',
    `- **Failed:** ${String(mine.reduce((sum, one) => sum + one.failed, 0))}`,
    `- **Where to look:** ${codeOr(mine[0]?.source)}`,
    `- **In the findings:** ${within.length > 0 ? within.map((finding) => String(finding.number)).join(', ') : 'none'}`,
    '',
  ];
}
