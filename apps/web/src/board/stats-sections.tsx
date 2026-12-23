// The stats overlay's panel (docs/specs/inspector.md, Key functionality 11): its head ("Stats",
// Copier, the fold button) and its six sections, each title a button opening and closing it. The
// open sections are kept in localStorage. A closed section keeps its figures in the page, hidden,
// with their `data-stat`, for the tests and the bench.
import { memo, useEffect, useRef, useState, type ReactElement } from 'react';
import { probe } from '../session/probe.js';
import { SESSION_KEY, sessionCommand, toggleSession } from '../session/commands.js';
import { openSessions } from '../session/open.js';
import { RecordIcon, SessionsIcon } from '../ui/action-icons.js';
import {
  OPEN_KEY,
  readOpen,
  statsText,
  type SectionId,
  type StatRow,
  type StatSection,
} from './stats-figures.js';

// How long "Copié" shows, in ms
const COPIED_MS = 2_000;

// The sections open, kept between visits (a storage the page cannot use: kept for the visit)
function useOpenSections(): [readonly SectionId[], (id: SectionId) => void] {
  const [open, setOpen] = useState<SectionId[]>(() => {
    try {
      return readOpen(localStorage.getItem(OPEN_KEY));
    } catch {
      return readOpen(null);
    }
  });

  const toggle = (id: SectionId): void => {
    setOpen((now) => {
      const next = now.includes(id) ? now.filter((other) => other !== id) : [...now, id];

      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        // Not kept
      }

      return next;
    });
  };

  return [open, toggle];
}

// A figure's data attributes, as `data-*` props
const dataOf = (row: StatRow): Record<string, string | number> =>
  Object.fromEntries(
    Object.entries(row.data ?? {}).map(([name, value]) => [`data-${name}`, value]),
  );

// Whether a figure shows the same: its text and its data
const sameRow = (a: { row: StatRow }, b: { row: StatRow }): boolean =>
  a.row.text === b.row.text &&
  a.row.name === b.row.name &&
  JSON.stringify(a.row.data) === JSON.stringify(b.row.data);

// A figure, rendered again only when it changes: a refresh while the board is busy (a drag of
// 1 000 bricks) touches only the few figures that moved
const Row = memo(function Row({ row }: { row: StatRow }): ReactElement {
  return (
    <div className="stats-row">
      <dt>{row.name}</dt>
      <dd data-stat={row.stat} {...dataOf(row)}>
        {row.text}
      </dd>
    </div>
  );
}, sameRow);

/**
 * StatsPanel
 *
 * Args:    sections: the figures now
 * Returns: the panel
 */
export function StatsPanel({ sections }: { sections: readonly StatSection[] }): ReactElement {
  const [open, toggle] = useOpenSections();
  const [folded, setFolded] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(copiedTimer.current);
    },
    [],
  );

  const copy = (): void => {
    void navigator.clipboard.writeText(statsText(sections)).then(() => {
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => {
        setCopied(false);
      }, COPIED_MS);
    });
  };

  return (
    <section aria-label="Stats" className="stats-overlay" data-testid="stats">
      <div className="stats-head">
        <span>Stats</span>
        <button type="button" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        {/* The panel is drawn again four times a second: the button follows the recorder without being told */}
        <button
          type="button"
          className="stats-record"
          aria-pressed={probe.lap !== undefined}
          aria-label={sessionCommand()}
          title={`${sessionCommand()} (${SESSION_KEY})`}
          onClick={toggleSession}
        >
          <RecordIcon />
        </button>
        <button
          type="button"
          className="stats-record"
          aria-label="Recorded sessions"
          title="Recorded sessions"
          onClick={() => {
            openSessions();
          }}
        >
          <SessionsIcon />
        </button>
        <button
          type="button"
          aria-expanded={!folded}
          aria-label={folded ? 'Unfold stats' : 'Fold stats'}
          onClick={() => {
            setFolded((now) => !now);
          }}
        >
          {folded ? '▸' : '▾'}
        </button>
      </div>
      <div className="stats-body" hidden={folded}>
        {sections.map((section) => {
          const shown = open.includes(section.id);

          return (
            <section key={section.id} className="stats-section">
              <h3>
                <button
                  type="button"
                  aria-expanded={shown}
                  onClick={() => {
                    toggle(section.id);
                  }}
                >
                  {section.title}
                </button>
              </h3>
              <dl hidden={!shown}>
                {section.rows.map((row) => (
                  <Row key={row.stat} row={row} />
                ))}
              </dl>
            </section>
          );
        })}
      </div>
    </section>
  );
}
