// "What was slow" (docs/specs/session-recorder.md, items 11 and 13; design A): the report's findings on the left,
// those that were felt first, and on the right the proof of the one chosen: a late frame cut in its parts, or a
// wait and a request unfolded down to the database.
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { causeWords } from '@applied/contracts/session-figures';
import type { Recording } from '@applied/contracts/session-recording';
import type { Finding, Report } from '@applied/contracts/session-report';
import {
  alike,
  frameCause,
  frameParts,
  nearest,
  refreshesMissed,
  traceLines,
  usualFrame,
  type Place,
} from './evidence.js';
import { Glyph, IconButton } from './icons.js';
import { lowerBound, type Lanes } from './lanes.js';
import { AROUND_HEIGHT, COLOURS, paintAround, sized } from './timeline-paint.js';
import { actionOf, clock, doing, duration, findingWords, shortRoute } from './words.js';

/** The colour of each place, always beside its name. */
export const PLACE_COLOURS: Record<Place, string> = {
  Page: COLOURS.page,
  Server: COLOURS.server,
  Database: COLOURS.database,
};

/** A small square of a colour, whose name is written beside it. */
export const Dot = ({ colour }: { colour: string }): ReactElement => (
  <span className="dot" style={{ background: colour }} />
);

/**
 * FindingList
 *
 * Args:    findings; started: the session's start (ms since the epoch); chosen: the number of the one shown;
 *          onChoose
 * Returns: the findings, those felt then the others, each with the number the report gives it
 */
export function FindingList({
  findings,
  started,
  chosen,
  onChoose,
}: {
  findings: readonly Finding[];
  started: number;
  chosen: number;
  onChoose: (number: number) => void;
}): ReactElement {
  const said = findings.map((finding) => ({ finding, words: findingWords(finding) }));
  // The group of the report's first is first: its numbers are read from the top
  const feltFirst = said[0]?.words.felt !== false;
  const group = (title: string, felt: boolean): ReactNode => {
    const mine = said.filter(({ words }) => words.felt === felt);

    return mine.length === 0 ? null : (
      <section aria-label={title}>
        <h3>{title}</h3>
        {mine.map(({ finding: { number, example }, words }) => (
          <button
            key={number}
            type="button"
            className="finding"
            aria-pressed={number === chosen}
            onClick={() => {
              onChoose(number);
            }}
          >
            <span className="number">{number}</span>
            <span className="finding-words">
              <span className="finding-title">{words.title}</span>
              <span className="muted">{words.why}</span>
            </span>
            <span className="finding-figures">
              <span className="strong">{words.big}</span>
              <span className="muted small">{clock(example.at - started)}</span>
            </span>
          </button>
        ))}
      </section>
    );
  };

  return (
    <nav className="findings" aria-label="What was slow">
      {feltFirst && group('Felt', true)}
      {group('Slow, but not felt', false)}
      {!feltFirst && group('Felt', true)}
    </nav>
  );
}

interface ProofProps {
  recording: Recording;
  lanes: Lanes;
  finding: Finding;
  /** Which of its times is shown, 0 for the longest. */
  time: number;
  onTime: (time: number) => void;
  onTimeline: () => void;
  onCopy: () => void;
}

/** The finding chosen, proved. */
export const Proof = (props: ProofProps): ReactElement =>
  props.finding.kind === 'frames' ? <FrameProof {...props} /> : <TraceProof {...props} />;

function ProofHead({
  title,
  about,
  onTimeline,
  onCopy,
}: {
  title: string;
  about: string;
  onTimeline: () => void;
  onCopy: () => void;
}): ReactElement {
  return (
    <div className="proof-head">
      <div>
        <h2>{title}</h2>
        <div className="muted">{about}</div>
      </div>
      <IconButton icon="timeline" name="Show on the timeline" keys="T" onPress={onTimeline} />
      <IconButton icon="copy" name="Copy as text" keys="Ctrl+C" onPress={onCopy} />
    </div>
  );
}

// A bar of a part, its length its share of the longest
const PartBar = ({ share, main }: { share: number; main: boolean }): ReactElement => (
  <div className="part-bar">
    <div
      style={{
        width: share > 0 ? `${String(Math.max(0.4, share * 100))}%` : 0,
        background: main ? COLOURS.page : '#7b8798',
      }}
    />
  </div>
);

function FrameProof({
  recording,
  lanes,
  finding,
  time,
  onTime,
  onTimeline,
  onCopy,
}: ProofProps): ReactElement {
  const { frames, info } = recording;
  const at = finding.times[time]?.at ?? finding.example.at;
  const row = lowerBound(frames.at, at);
  const interval = Number(frames.interval[row]);
  const parts = useMemo(() => frameParts(frames, row, usualFrame(finding)), [frames, row, finding]);
  const cause = useMemo(
    () =>
      at === finding.example.at
        ? finding.cause
        : causeWords(frameCause(recording, row, lanes.tasks)),
    [recording, lanes, finding, at, row],
  );
  const missed = refreshesMissed(recording, interval);
  const action = actionOf(finding);

  return (
    <div className="proof">
      <ProofHead
        title={cause}
        about={[
          clock(at - info.started, 3),
          action === undefined ? 'nothing was asked' : `while ${doing(action)}`,
          `${String(missed)} ${missed === 1 ? 'refresh' : 'refreshes'} missed`,
        ].join(' · ')}
        onTimeline={onTimeline}
        onCopy={onCopy}
      />
      <section>
        <div className="proof-row small">
          <h3 className="grow">Its parts</h3>
          <span className="muted figure">this one</span>
          <span className="muted figure">usual</span>
        </div>
        {parts.map(({ name, took, usual }, i) => (
          <div key={name} className={i === 0 ? 'proof-row part main' : 'proof-row part'}>
            <span className="part-name">{name}</span>
            <PartBar share={took / Math.max(Number(parts[0]?.took), 0.1)} main={i === 0} />
            <span className="figure">{duration(took)}</span>
            <span className="figure muted usual">{duration(usual)}</span>
          </div>
        ))}
      </section>
      <section>
        <div className="proof-row small legend">
          <h3 className="grow">The frames around it</h3>
          <span className="muted">
            <Dot colour={COLOURS.calm} />
            shown after
          </span>
          <span className="muted">
            <Dot colour={COLOURS.page} />
            the page’s work
          </span>
          <span className="muted">
            <Dot colour={COLOURS.late} />
            late, over the line
          </span>
        </div>
        <FramesAround lanes={lanes} at={at} interval={interval} />
      </section>
      <section>
        <h3>
          {finding.times.length > 1
            ? `${String(finding.times.length)} late frames with this cause`
            : 'No other late frame with this cause'}
        </h3>
        <Times finding={finding} started={info.started} time={time} onTime={onTime} />
      </section>
    </div>
  );
}

// Past this many, the rest is said by its number: the timeline has them all
const TIMES_SHOWN = 24;

// Each time a finding came back, to be chosen
function Times({
  finding,
  started,
  time,
  onTime,
}: {
  finding: Finding;
  started: number;
  time: number;
  onTime: (time: number) => void;
}): ReactElement | null {
  const { times } = finding;

  return times.length < 2 ? null : (
    <div className="times">
      {times.slice(0, TIMES_SHOWN).map((one, i) => (
        <button
          key={`${one.trace} ${String(one.at)}`}
          type="button"
          className="time"
          aria-pressed={i === time}
          onClick={() => {
            onTime(i);
          }}
        >
          <span className="strong">{duration(one.time)}</span>
          <span className="muted small">{clock(one.at - started, 1)}</span>
        </button>
      ))}
      {times.length > TIMES_SHOWN && (
        <span className="muted small">and {String(times.length - TIMES_SHOWN)} shorter</span>
      )}
    </div>
  );
}

// The frames round a late one, each as wide and as high as it lasted
function FramesAround({
  lanes,
  at,
  interval,
}: {
  lanes: Lanes;
  at: number;
  interval: number;
}): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useWidth(canvas);

  useEffect(() => {
    const made = canvas.current && width > 0 && sized(canvas.current, width, AROUND_HEIGHT);

    if (made) {
      paintAround(made.to, lanes, { at, interval }, width);
    }
  }, [lanes, at, interval, width]);

  return (
    <canvas
      ref={canvas}
      className="frames-around"
      role="img"
      aria-label={`The frame of ${duration(interval)} among those around it, late from ${lanes.late.toFixed(1)} ms`}
    />
  );
}

/** An element's width, followed as the window changes; 0 until it is known. */
export function useWidth(element: { current: HTMLElement | null }): number {
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const { current } = element;

    if (!current) {
      return undefined;
    }

    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(entry?.contentRect.width ?? 0));
    });
    observer.observe(current);

    return () => {
      observer.disconnect();
    };
  }, [element]);

  return width;
}

const AXIS_STEPS = [5, 10, 20, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 30_000, 60_000];

function TraceProof({ recording, finding, onTimeline, onCopy }: ProofProps): ReactElement {
  const [all, setAll] = useState(false);
  const { lines, folded, total } = useMemo(
    () => traceLines(recording, finding, all),
    [recording, finding, all],
  );
  const { title, longest } = useMemo(() => alike(recording, finding), [recording, finding]);
  const step = AXIS_STEPS.find((one) => total / one <= 5) ?? 60_000;
  const { example, usual, count: many, of } = finding;
  const percent = (ms: number): string => `${String((ms / total) * 100)}%`;

  return (
    <div className="proof">
      <ProofHead
        title={finding.cause}
        about={[
          clock(example.at - recording.info.started, 3),
          finding.name,
          many > 1
            ? `${String(many)} times out of ${String(of)}`
            : of > 1
              ? `usually ${duration(usual)}`
              : '',
        ]
          .filter((words) => words !== '')
          .join(' · ')}
        onTimeline={onTimeline}
        onCopy={onCopy}
      />
      <section>
        <div className="trace-row trace-head small muted">
          <span className="trace-name legend">
            {Object.entries(PLACE_COLOURS).map(([place, colour]) => (
              <span key={place}>
                <Dot colour={colour} />
                {place}
              </span>
            ))}
          </span>
          <span className="trace-axis">
            {Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step)
              .filter((ms) => ms < total * 0.94)
              .map((ms) => (
                <span key={ms} style={{ left: percent(ms) }}>
                  {duration(ms)}
                </span>
              ))}
          </span>
          <span className="figure">took</span>
          <span className="figure">usual</span>
        </div>
        <ul className="trace" aria-label="Its thread, from the hand to the database">
          {lines.map((line, i) => {
            const colour = PLACE_COLOURS[line.place];
            const after = line.after ?? 0;
            const share = line.took / total;
            // The note after its bar, before it, or inside when neither has room
            const right = after / total + share < 0.72;
            const inside = !right && share > 0.35;

            return (
              <li
                key={`${String(i)} ${line.name}`}
                className={line.main ? 'trace-row main' : 'trace-row'}
              >
                <span
                  className="trace-name"
                  style={{ paddingLeft: 8 + Math.min(line.depth, 8) * 16 }}
                  title={`${line.name}, ${line.place.toLowerCase()}`}
                >
                  <Dot colour={line.after === undefined ? '#fff' : colour} />
                  <span className="cut">{shortRoute(line.name)}</span>
                </span>
                <span className="trace-bar">
                  {line.after !== undefined && (
                    <span
                      className="bar"
                      style={{
                        left: percent(after),
                        width: `max(3px, ${percent(line.took)})`,
                        borderColor: colour,
                        background: line.waits ? '#fff' : colour,
                      }}
                    />
                  )}
                  <span
                    className={inside ? 'note inside' : 'note'}
                    style={
                      right || inside
                        ? { left: `calc(${percent(inside ? after : after + line.took)} + 8px)` }
                        : { right: `calc(${percent(total - after)} + 8px)` }
                    }
                  >
                    {line.note}
                  </span>
                </span>
                <span className="figure">{duration(line.took)}</span>
                <span className="figure muted usual">
                  {line.usual === undefined ? '–' : duration(line.usual)}
                </span>
              </li>
            );
          })}
        </ul>
        {(folded > 0 || all) && (
          <button
            type="button"
            className="plain-button"
            onClick={() => {
              setAll(!all);
            }}
          >
            {all ? 'Only the longest lines' : `Show ${String(folded)} shorter lines`}
          </button>
        )}
      </section>
      <section>
        <h3>{title}</h3>
        {longest.map(({ name, took, mine }, i) => (
          <div
            key={`${String(i)} ${name}`}
            className={mine ? 'proof-row alike main' : 'proof-row alike'}
          >
            <span className="part-name">{name}</span>
            <PartBar share={took / Math.max(Number(longest[0]?.took), 0.1)} main={mine} />
            <span className="figure">{duration(took)}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

/**
 * NothingSlow
 *
 * Args:    recording; report
 * Returns: what is said of a session without any finding: that nothing was slow, and what came the nearest to a
 *          limit; or that nothing was recorded
 */
export function NothingSlow({
  recording,
  report,
}: {
  recording: Recording;
  report: Report;
}): ReactElement {
  const near = useMemo(() => nearest(recording), [recording]);

  if (near.length === 0) {
    return (
      <div className="alone">
        <h2>Nothing was recorded</h2>
        <p className="muted">
          It ended before a frame was shown or an action made: there is nothing to say of it.
        </p>
      </div>
    );
  }

  return (
    <div className="split">
      <div className="findings nothing">
        <span className="good">
          <Glyph name="ok" px={22} />
        </span>
        <div>
          <h2>Nothing was slow</h2>
          <p className="muted">
            {report.figures.frames > 0
              ? 'No frame late, no action, request or page over its limit.'
              : 'No action, request or page over its limit. No frame was recorded.'}
          </p>
        </div>
      </div>
      <div className="proof">
        <h2>The nearest to a limit</h2>
        <div>
          {near.map(({ name, about, at, took, limit }) => (
            <div key={name} className="near">
              <div className="near-name">
                <div>{name}</div>
                <div className="muted small">
                  {[about, `at ${clock(at)}`].filter((word) => word !== '').join(', ')}
                </div>
              </div>
              <div className="near-bar">
                <div style={{ width: `${String(Math.min(100, (took / limit) * 100))}%` }} />
              </div>
              <span className="near-took strong">{duration(took)}</span>
              <span className="near-limit muted">of {duration(limit)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
