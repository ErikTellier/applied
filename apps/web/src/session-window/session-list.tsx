// The recordings kept (docs/specs/session-recorder.md): the list opened under its button, each recording opened, pinned,
// or deleted after a question in its row, as a project's versions are; and what is shown when there is none yet.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Glyph, IconButton, RecordMark } from './icons.js';
import { journeyOf, lengthOfListed, type Listed } from './recordings.js';
import { day, size } from './words.js';

/** The board opened with a recording of all of it: in its own window, the app points the board's there. */
const recordSession = (): void => {
  window.open('/?record', '_blank', 'noopener');
};

/**
 * RecordingList
 *
 * Args:    recordings; open: the id of the one shown; onOpen, onPin, onDelete: done to one; onClose
 * Returns: the list, over the window; the keyboard goes up and down in it, Escape closes it
 */
export function RecordingList({
  recordings,
  open,
  onOpen,
  onPin,
  onDelete,
  onClose,
}: {
  recordings: readonly Listed[];
  open: string | undefined;
  onOpen: (id: string) => void;
  onPin: (recording: Listed) => void;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}): ReactElement {
  const list = useRef<HTMLUListElement>(null);
  const [asking, setAsking] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const { current } = list;
    (
      current?.querySelector<HTMLElement>('.recording[aria-current]') ??
      current?.querySelector<HTMLElement>('.recording')
    )?.focus();
  }, []);

  const onKey = (event: KeyboardEvent): void => {
    const way = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;

    if (way !== 0) {
      event.preventDefault();
      const rows = [...(list.current?.querySelectorAll<HTMLElement>('.recording') ?? [])];
      const row = (event.target as HTMLElement).closest('li')?.querySelector('.recording');
      rows[rows.findIndex((one) => one === row) + way]?.focus();
    }
  };

  return (
    <>
      <div className="behind" onPointerDown={onClose} />
      <div className="panel recordings" role="dialog" aria-label="Recordings">
        <ul ref={list} onKeyDown={onKey}>
          {recordings.map((one) => {
            const { id, started, app, pinned, bytes, running } = one;
            const name = day(Date.parse(started));

            return (
              <li key={id}>
                {asking === id ? (
                  <div className="recording-ask">
                    <span>Delete it? It is gone for good.</span>
                    <button
                      type="button"
                      className="button danger"
                      autoFocus
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        void onDelete(id).finally(() => {
                          setBusy(false);
                          setAsking(undefined);
                        });
                      }}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className="button"
                      disabled={busy}
                      onClick={() => {
                        setAsking(undefined);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="recording"
                      aria-current={id === open ? 'true' : undefined}
                      onClick={() => {
                        onOpen(id);
                      }}
                    >
                      <span className="recording-name">
                        {running && <RecordMark px={13} />}
                        {name}
                      </span>
                      <span className="muted small">
                        {[lengthOfListed(one), journeyOf(one), app?.version, size(bytes)]
                          .filter((word) => word !== undefined && word !== '')
                          .join(' · ')}
                      </span>
                    </button>
                    <IconButton
                      icon="pin"
                      name={
                        pinned === true
                          ? `Stop keeping ${name}`
                          : `Keep ${name}, whatever comes after it`
                      }
                      pressed={pinned === true}
                      onPress={() => {
                        onPin(one);
                      }}
                    />
                    <IconButton
                      icon="delete"
                      name={running ? 'Stop it first, to delete it' : `Delete ${name}`}
                      disabled={running}
                      onPress={() => {
                        setAsking(id);
                      }}
                    />
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <p className="muted small">The last 20 are kept, and those pinned.</p>
        <button type="button" className="button wide" onClick={recordSession}>
          <RecordMark px={14} />
          Record this session
        </button>
      </div>
    </>
  );
}

/** What the window says when nothing was ever recorded. */
export function NoRecording(): ReactElement {
  return (
    <div className="alone">
      <svg aria-hidden="true" width="260" height="64" viewBox="0 0 260 64">
        <path d="M0 52.5h260" stroke="#d5d9df" />
        {Array.from({ length: 32 }, (_, i) => (
          <rect
            key={i}
            x={i * 8 + 3}
            y={i === 21 ? 14 : 42}
            width="5.5"
            height={i === 21 ? 38 : 10}
            rx="1"
            fill={i === 21 ? '#7b8494' : '#d3d9e2'}
          />
        ))}
        <path d="M0 31.5h260" stroke="#8a93a1" strokeWidth="1.5" strokeDasharray="6 4" />
      </svg>
      <div>
        <h2>No recording yet</h2>
        <p className="muted">Record while you work, then stop: what was slow is listed here.</p>
      </div>
      <button type="button" className="button record" onClick={recordSession}>
        <span className="record-ground">
          <RecordMark px={14} />
        </span>
        Record this session
      </button>
      <dl>
        <dt>With the opening</dt>
        <dd>
          add <strong>?record</strong> to the address
        </dd>
        <dt>The same each time</dt>
        <dd>
          <strong>pnpm session</strong> plays the journey
        </dd>
        <dt>What is kept</dt>
        <dd>Times, counts and sizes, never what you write. On this PC, the last 20.</dd>
      </dl>
    </div>
  );
}

/**
 * OutPanel
 *
 * Args:    onReport, onCommand: what each line copies; onClose
 * Returns: how a recording leaves the window: its report as text, and the command that exports it
 */
export function OutPanel({
  onReport,
  onCommand,
  onClose,
}: {
  onReport: () => void;
  onCommand: () => void;
  onClose: () => void;
}): ReactElement {
  return (
    <>
      <div className="behind" onPointerDown={onClose} />
      <div className="panel out" role="dialog" aria-label="Export">
        <button type="button" className="line" autoFocus onClick={onReport}>
          <Glyph name="copy" />
          <span>
            <span>Copy the whole report</span>
            <span className="muted small">In Markdown, for a developer or an agent</span>
          </span>
        </button>
        <button type="button" className="line" onClick={onCommand}>
          <Glyph name="out" />
          <span>
            <span>Copy the export’s command</span>
            <span className="muted small">OpenTelemetry’s files, for Grafana</span>
          </span>
        </button>
      </div>
    </>
  );
}
