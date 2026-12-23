// Two recordings compared (docs/specs/session-recorder.md, item 14): each figure on both sides, the difference, and
// the noise it has to pass to mean anything. What is better, worse or only noise is said by session.compare.ts, in a
// word and a shape as much as a colour.
import { useEffect, useState, type ReactElement } from 'react';
import type { Change, Comparison } from '@applied/contracts/session-compare';
import type { Report } from '@applied/contracts/session-report';
import { Glyph, type IconName } from './icons.js';
import { readBeside } from './read.js';
import type { Side } from './recordings.js';
import { count, duration, size } from './words.js';

const VERDICTS: Record<Change['verdict'], { word: string; icon: IconName; look: string }> = {
  better: { word: 'Better', icon: 'down', look: 'good' },
  worse: { word: 'Worse', icon: 'up', look: 'bad' },
  same: { word: 'Noise', icon: 'noise', look: 'muted' },
  new: { word: 'New', icon: 'plus', look: 'muted' },
  gone: { word: 'Gone', icon: 'minus', look: 'muted' },
};

/** A figure of a comparison, in its own unit. */
const amount = (value: number, kind: Change['kind']): string =>
  kind === 'count' ? count(value) : kind === 'size' ? size(value) : duration(value);

/** A difference, signed. */
export function signed(value: number, kind: Change['kind']): string {
  const said = amount(Math.abs(value), kind);
  // What rounds to nothing has no side
  return /^0(\.0)?( |$)/u.test(said) ? said : `${value < 0 ? '−' : '+'}${said}`;
}

/**
 * summary
 *
 * Args:    comparison
 * Returns: what changed in a line, then the largest gain and the largest loss in words
 */
export function summary({ changes }: Comparison): { title: string; about: string } {
  const many = (verdict: Change['verdict']): number =>
    changes.filter((change) => change.verdict === verdict).length;
  const parts = [
    [many('better'), 'better'],
    [many('worse'), 'worse'],
    [many('new'), 'new'],
    [many('gone'), 'gone'],
  ].filter(([number]) => Number(number) > 0);
  const same = `${String(many('same'))} within the noise`;
  const told = (['better', 'worse'] as const).flatMap((verdict) => {
    const change = changes.find((one) => one.verdict === verdict);
    return change?.before === undefined || change.after === undefined
      ? []
      : `${verdict === 'better' ? 'Best gain' : 'Worst loss'}: ${change.name}, ${amount(change.before, change.kind)} to ${amount(change.after, change.kind)}.`;
  });

  return {
    title:
      parts.length === 0
        ? 'Nothing changed'
        : [...parts.map((part) => part.join(' ')), same].join(', '),
    about: parts.length === 0 ? `Every figure is ${same.replace(/^\d+ /u, '')}.` : told.join(' '),
  };
}

// How far a difference is drawn from the middle, in px: the noise is always as wide
const NOISE_PX = 12;
const FAR_PX = 100;

const trackOf = ({ ratio, noise, verdict }: Change): number => {
  const times = noise > 0 && Number.isFinite(ratio) ? ratio / noise : Math.sign(ratio) * 100;
  // What is only noise stays in it, a figure that was 0 on one side too
  const most = verdict === 'same' ? NOISE_PX : FAR_PX;
  return Math.max(-most, Math.min(most, times * NOISE_PX));
};

/**
 * Compare
 *
 * Usage:   keyed by the two compared, so that others begin again from nothing
 * Args:    sides: what can be compared; before, after: the two chosen (places in sides); onSides: others chosen;
 *          onReport: told what was compared, for the copy
 * Returns: the comparison
 */
export function Compare({
  sides,
  before,
  after,
  onSides,
  onReport,
}: {
  sides: readonly Side[];
  before: Side;
  after: Side;
  onSides: (before: Side, after: Side) => void;
  onReport: (report: Report | undefined) => void;
}): ReactElement {
  const [found, setFound] = useState<{ comparison: Comparison } | { failed: string }>();
  const same = before === after;
  // By their names: the list read again when the window has the keyboard back makes other sides, of the same plays
  const [old, young] = [before.ids.join(' '), after.ids.join(' ')];

  useEffect(() => {
    if (same) {
      return undefined;
    }

    const leave = new AbortController();
    readBeside(
      { what: 'compare', before: old.split(' '), after: young.split(' ') },
      leave.signal,
    ).then(
      ({ compared }) => {
        if (compared.comparison) {
          setFound({ comparison: compared.comparison });
          onReport(compared);
        }
      },
      (error: unknown) => {
        setFound({ failed: error instanceof Error ? error.message : 'They could not be read.' });
      },
    );

    return () => {
      leave.abort();
      onReport(undefined);
    };
  }, [old, young, same, onReport]);

  const comparison = found && 'comparison' in found ? found.comparison : undefined;
  const said = comparison && summary(comparison);

  return (
    <div className="compare">
      <div className="compare-head">
        <div className="grow">
          <h2 role="status">
            {same
              ? 'Choose another recording to compare with'
              : (said?.title ?? (found && 'failed' in found ? found.failed : 'Reading both…'))}
          </h2>
          <div className="muted">{said?.about}</div>
        </div>
        <SideChoice
          label="Before"
          sides={sides}
          side={before}
          onSide={(side) => {
            onSides(side, after);
          }}
        />
        <SideChoice
          label="After"
          sides={sides}
          side={after}
          onSide={(side) => {
            onSides(before, side);
          }}
        />
      </div>
      {comparison && (
        <>
          <Warnings comparison={comparison} />
          <div className="table-scroll">
            <table className="table compare-table">
              <colgroup>
                {['28%', '10%', '10%', '11%', '10%', '20%', '11%'].map((width, i) => (
                  <col key={i} style={{ width }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Figure</th>
                  <th scope="col" className="right">
                    Before
                  </th>
                  <th scope="col" className="right">
                    After
                  </th>
                  <th scope="col" className="right">
                    Difference
                  </th>
                  <th scope="col" className="right">
                    Noise
                  </th>
                  <th scope="col">
                    <span className="less-more">
                      <span>less</span>
                      <span>more</span>
                    </span>
                  </th>
                  <th scope="col">Verdict</th>
                </tr>
              </thead>
              <tbody>
                {comparison.changes.map((change) => (
                  <ChangeRow key={change.key} change={change} />
                ))}
              </tbody>
            </table>
            <p className="muted small noise-legend">
              <span className="noise-sample" />
              the noise: the least change that would have been told; every line is drawn in times
              its own
            </p>
          </div>
        </>
      )}
    </div>
  );
}

function ChangeRow({ change }: { change: Change }): ReactElement {
  const { name, kind, before, after, noise, verdict } = change;
  const { word, icon, look } = VERDICTS[verdict];
  const told = verdict === 'better' || verdict === 'worse';
  const far = trackOf(change);
  const both = before !== undefined && after !== undefined;

  return (
    <tr>
      <td className={told ? 'strong' : ''}>
        <span className="cut" title={name}>
          {name}
        </span>
      </td>
      <td className="right">{before === undefined ? '–' : amount(before, kind)}</td>
      <td className="right">{after === undefined ? '–' : amount(after, kind)}</td>
      <td className={told ? 'right strong' : 'right'}>
        {both ? signed(after - before, kind) : '–'}
      </td>
      <td className="right muted">
        {both && before > 0 ? `±${amount(before * noise, kind)}` : '–'}
      </td>
      <td aria-hidden="true">
        {both && (
          <span className={`track ${look}`}>
            <span className="track-noise" />
            {told && (
              <span
                className="track-line"
                style={{ left: `calc(50% + ${String(Math.min(0, far))}px)`, width: Math.abs(far) }}
              />
            )}
            <span
              className={told ? 'track-dot told' : 'track-dot'}
              style={{ left: `calc(50% + ${String(far)}px)` }}
            />
          </span>
        )}
      </td>
      <td>
        <span className={`verdict ${look}`}>
          <Glyph name={icon} px={14} />
          {word}
        </span>
      </td>
    </tr>
  );
}

// What makes a comparison less than fair, said before its figures are believed
function Warnings({ comparison }: { comparison: Comparison }): ReactElement | null {
  const { machine, guessed, steps } = comparison;
  const said = [
    machine.length > 0
      ? `Not the same machine, nor the same window (${machine.join(', ').replace('_', ' ')}): a difference may come from that.`
      : '',
    steps.before === steps.after
      ? ''
      : `Not the same journey: ${count(steps.before)} actions and openings before, ${count(steps.after)} after.`,
    guessed
      ? 'One recording on each side: the noise is assumed, not measured, and only large changes are told.'
      : '',
  ].filter((line) => line !== '');

  return said.length === 0 ? null : (
    <div className="notice">
      <Glyph name="warning" />
      <div>
        {said.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
    </div>
  );
}

// A side: a card that opens the browser's own list, so that the keyboard has it
function SideChoice({
  label,
  sides,
  side,
  onSide,
}: {
  label: string;
  sides: readonly Side[];
  side: Side;
  onSide: (side: Side) => void;
}): ReactElement {
  return (
    <label className="side">
      <span>
        <span className="strong">{label}</span>
        <span className="muted small">
          {side.name} · {side.about}
        </span>
      </span>
      <Glyph name="down" px={12} />
      <select
        aria-label={label}
        value={String(sides.indexOf(side))}
        onChange={(event) => {
          const chosen = sides[Number(event.currentTarget.value)];

          if (chosen) {
            onSide(chosen);
          }
        }}
      >
        {sides.map(({ ids, name, about }, i) => (
          <option key={ids[0]} value={i}>
            {`${name} · ${about}`}
          </option>
        ))}
      </select>
    </label>
  );
}
