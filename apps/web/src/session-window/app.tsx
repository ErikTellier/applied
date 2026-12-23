// The Session window (docs/specs/session-recorder.md, items 9 to 14; design A, "Les constats"): a recording opened, its
// figures at the top, the strip of all of it, then one of three views: what was slow, the timeline, the operations;
// or two recordings compared. What is shown is in the address, so that a reload, or a link, gives it again.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { Recording } from '@applied/contracts/session-recording';
import { reportMarkdown, type Report } from '@applied/contracts/session-report';
import { Compare } from './compare.js';
import { FindingList, NothingSlow, Proof } from './findings.js';
import { IconButton, Glyph } from './icons.js';
import { lanesOf, lengthOf, type Lanes } from './lanes.js';
import { Operations } from './operations.js';
import { readBeside } from './read.js';
import {
  deleteRecording,
  fetchRecordings,
  journeyOf,
  pinRecording,
  sidesOf,
  type Listed,
  type Side,
} from './recordings.js';
import { NoRecording, OutPanel, RecordingList } from './session-list.js';
import { StretchShown } from './stretch.js';
import { Strip } from './strip.js';
import type { Picked } from './timeline-paint.js';
import { isField, Timeline } from './timeline.js';
import { clock, count, day, duration, size } from './words.js';

const VIEWS = [
  { view: 'findings', icon: 'findings', name: 'What was slow' },
  { view: 'timeline', icon: 'timeline', name: 'Timeline' },
  { view: 'operations', icon: 'table', name: 'Operations' },
] as const;
type View = (typeof VIEWS)[number]['view'];

/** A recording read, and what the views need of it. */
interface Read {
  id: string;
  recording: Recording;
  report: Report;
  lanes: Lanes;
  stretch: StretchShown;
}

type Shown = { reading: string } | { failed: string; id: string } | Read;

const asked = new URLSearchParams(window.location.search);
const viewAsked = VIEWS.find(({ view }) => view === asked.get('view'))?.view ?? 'findings';

// How long what was done is said, ms
const SAID_MS = 3_000;
// A finding shown on the timeline: how much more than itself is seen
const ROOM = 4;
const LEAST_ROOM_MS = 400;

/** The Session window. */
export function SessionWindow(): ReactElement {
  const [recordings, setRecordings] = useState<Listed[]>();
  const [shown, setShown] = useState<Shown>();
  const [view, setView] = useState<View>(viewAsked);
  const [chosen, setChosen] = useState(Number(asked.get('finding')) || 1);
  const [time, setTime] = useState<number>();
  const [picked, setPicked] = useState<Picked>();
  const [panel, setPanel] = useState<'list' | 'out'>();
  const [sides, setSides] = useState<{ before: string; after: string } | undefined>(() => {
    const before = asked.get('before');
    const after = asked.get('after');
    return before !== null && after !== null ? { before, after } : undefined;
  });
  const [compared, setCompared] = useState<Report>();
  const [said, setSaid] = useState<string>();
  const [unreached, setUnreached] = useState(false);

  const load = useCallback(async (): Promise<Listed[]> => {
    try {
      const listed = await fetchRecordings();
      setRecordings(listed);
      setUnreached(false);
      return listed;
    } catch {
      setUnreached(true);
      return [];
    }
  }, []);

  const open = useCallback((id: string) => {
    setPanel(undefined);
    setSides(undefined);
    setShown({ reading: id });
    setPicked(undefined);
    setTime(undefined);
  }, []);

  // The one asked for, else the last that ended
  useEffect(() => {
    void load().then((listed) => {
      const id = asked.get('recording') ?? listed.find((one) => !one.running)?.id ?? listed[0]?.id;

      if (id !== undefined) {
        setShown({ reading: id });
      }
    });
  }, [load]);

  // Back from the board, where one was perhaps recorded
  useEffect(() => {
    const again = (): void => {
      void load();
    };
    window.addEventListener('focus', again);

    return () => {
      window.removeEventListener('focus', again);
    };
  }, [load]);

  const reading = shown && 'reading' in shown ? shown.reading : undefined;

  useEffect(() => {
    if (reading === undefined) {
      return undefined;
    }

    const leave = new AbortController();
    readBeside({ what: 'read', id: reading }, leave.signal).then(
      ({ recording, report }) => {
        const lanes = lanesOf(recording);
        setShown({ id: reading, recording, report, lanes, stretch: new StretchShown(lanes) });
      },
      (error: unknown) => {
        setShown({
          id: reading,
          failed: error instanceof Error ? error.message : 'The recording could not be read.',
        });
      },
    );

    return () => {
      leave.abort();
    };
  }, [reading]);

  const read = shown && 'recording' in shown ? shown : undefined;
  const id = reading ?? (shown && 'id' in shown ? shown.id : undefined);
  const listed = recordings?.find((one) => one.id === id);
  const findings = read?.report.findings ?? [];
  const finding = findings.find(({ number }) => number === chosen) ?? findings[0];
  const timeShown =
    finding === undefined
      ? 0
      : (time ??
        Math.max(
          0,
          finding.times.findIndex(({ at }) => at === finding.example.at),
        ));
  const choices = useMemo(() => sidesOf(recordings ?? []), [recordings]);
  const sideOf = (name: string): Side | undefined => choices.find(({ ids }) => ids.includes(name));
  const before = sides && sideOf(sides.before);
  const after = sides && sideOf(sides.after);
  const comparing = before !== undefined && after !== undefined;

  useEffect(() => {
    if (id !== undefined) {
      const query = new URLSearchParams({ recording: id });

      if (sides) {
        query.set('before', sides.before);
        query.set('after', sides.after);
      } else {
        query.set('view', view);
        query.set('finding', String(chosen));
      }

      window.history.replaceState(null, '', `?${query.toString()}`);
    }
  }, [id, view, chosen, sides]);

  useEffect(() => {
    document.title = comparing
      ? 'Two recordings compared – Sessions'
      : listed
        ? `${day(Date.parse(listed.started))} – Sessions`
        : 'Sessions';
  }, [listed, comparing]);

  useEffect(() => {
    if (said === undefined) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setSaid(undefined);
    }, SAID_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [said]);

  const copy = (text: string, what: string): void => {
    setPanel(undefined);
    navigator.clipboard.writeText(text).then(
      () => {
        setSaid(`${what} copied`);
      },
      () => {
        setSaid('The clipboard refused it');
      },
    );
  };
  // A play of a journey told alone, as it is here: the command would bring the others of its run, and other numbers
  const alone = listed?.journey?.run === undefined ? '' : ' --alone';
  const command = `pnpm session report ${id ?? 'last'}${alone}`;

  const copyShown = (): void => {
    if (comparing) {
      if (compared) {
        copy(
          reportMarkdown(compared, {
            command: `pnpm session report ${sides?.after ?? ''} --against ${sides?.before ?? ''}`,
          }),
          'The comparison',
        );
      }
    } else if (read) {
      if (view === 'findings' && finding) {
        const text = reportMarkdown(read.report, { finding: finding.number, command });
        const again = `${command} --finding ${String(finding.number)}`;
        copy(`${text.trimEnd()}\n\nThe same, from the repository: \`${again}\`.\n`, 'The finding');
      } else {
        copy(reportMarkdown(read.report, { command }), 'The report');
      }
    }
  };

  // The finding, or one of its times, on the timeline
  const showOnTimeline = (number = finding?.number): void => {
    const one = findings.find((candidate) => candidate.number === number);

    if (!read || !one) {
      return;
    }

    const { recording, lanes, stretch } = read;
    const at =
      one.number === finding?.number
        ? (one.times[timeShown]?.at ?? one.example.at)
        : one.example.at;

    if (one.kind === 'frames') {
      const row = recording.frames.at.indexOf(at);
      setPicked({ row });
      stretch.around(at, Math.max(LEAST_ROOM_MS, one.worst * ROOM) * 2);
    } else {
      const lane = (['openings', 'actions', 'requests', 'server'] as const).find((candidate) =>
        lanes[candidate].spans.some(
          (span) => span.trace === one.example.trace && span.start === at,
        ),
      );
      const span =
        lane &&
        lanes[lane].spans.find(
          (candidate) => candidate.trace === one.example.trace && candidate.start === at,
        );

      if (lane && span) {
        setPicked({ lane, span, lasts: lengthOf(span) });
      }

      stretch.around(at + one.worst / 2, Math.max(LEAST_ROOM_MS, one.worst * ROOM));
    }

    setView('timeline');
  };

  const choose = (number: number): void => {
    setChosen(number);
    setTime(undefined);

    if (view === 'timeline') {
      showOnTimeline(number);
    } else {
      setView('findings');
    }
  };

  const compare = (): void => {
    const mine = id === undefined ? undefined : sideOf(id);

    if (!mine || choices.length < 2) {
      setSaid('Another recording is needed, to compare with this one');
      return;
    }

    // With the one made before it: an improvement is looked for that way; the first with the next
    const place = choices.indexOf(mine);
    const other = choices[place + 1] ?? choices[place - 1];

    if (other) {
      const [old, young] = place + 1 < choices.length ? [other, mine] : [mine, other];
      setSides({ before: String(old.ids[0]), after: String(young.ids[0]) });
    }
  };

  const pin = (one: Listed): void => {
    pinRecording(one.id, one.pinned !== true)
      .then(load)
      .then(
        () => {
          setSaid(one.pinned === true ? 'No longer kept past the last 20' : 'Kept');
        },
        () => {
          setSaid('It could not be pinned');
        },
      );
  };

  const remove = async (gone: string): Promise<void> => {
    try {
      await deleteRecording(gone);
    } catch (error) {
      setSaid(error instanceof Error ? error.message : 'It could not be deleted');
      return;
    }

    const left = await load();
    setSides(undefined);

    if (gone === id) {
      const [next] = left;
      setShown(next && { reading: next.id });
    }
  };

  // Every command by its key: held in a reference, the listener is put once
  const keys = useRef<(event: KeyboardEvent) => void>(undefined);

  // Before the screen shows it: a key pressed at once finds what is shown
  useLayoutEffect(() => {
    keys.current = (event) => {
      if (event.key === 'Escape') {
        if (panel) {
          setPanel(undefined);
        } else if (sides) {
          setSides(undefined);
        }

        return;
      }

      const run = (() => {
        if (event.ctrlKey && !event.altKey && !event.shiftKey) {
          return {
            o: () => {
              setPanel(panel === 'list' ? undefined : 'list');
            },
            e:
              read &&
              (() => {
                setPanel(panel === 'out' ? undefined : 'out');
              }),
            // Words selected are copied as anywhere
            c: window.getSelection()?.isCollapsed === false ? undefined : copyShown,
          }[event.key.toLowerCase()];
        }

        if (event.ctrlKey || event.metaKey || event.altKey || isField(event.target) || panel) {
          return undefined;
        }

        if (sides) {
          return {
            x: () => {
              setSides({ before: sides.after, after: sides.before });
            },
          }[event.key];
        }

        const number = Number(event.key);

        return number >= 1 && number <= VIEWS.length
          ? () => {
              setView(VIEWS[number - 1]?.view ?? 'findings');
            }
          : {
              c: compare,
              p:
                listed &&
                (() => {
                  pin(listed);
                }),
              t: () => {
                showOnTimeline();
              },
            }[event.key];
      })();

      if (run) {
        event.preventDefault();
        run();
      }
    };
  });

  useEffect(() => {
    const onDown = (event: KeyboardEvent): void => {
      keys.current?.(event);
    };
    window.addEventListener('keydown', onDown);

    return () => {
      window.removeEventListener('keydown', onDown);
    };
  }, []);

  const none = recordings?.length === 0 && shown === undefined;
  const header = (title: string, about: string, buttons: ReactNode): ReactElement => (
    <header className="top">
      <IconButton
        icon="list"
        name="Recordings"
        keys="Ctrl+O"
        pressed={panel === 'list' || none}
        disabled={none}
        onPress={() => {
          setPanel(panel === 'list' ? undefined : 'list');
        }}
      />
      <h1>{title}</h1>
      <span className="muted cut">{about}</span>
      <span className="grow" />
      {buttons}
    </header>
  );

  const body = (): ReactNode => {
    if (unreached && !read) {
      return (
        <>
          {header('Sessions', '', null)}
          <div className="alone">
            <h2>The server does not answer</h2>
            <button
              type="button"
              className="button"
              onClick={() => {
                window.location.reload();
              }}
            >
              Try again
            </button>
          </div>
        </>
      );
    }

    if (none) {
      return (
        <>
          {header('Recordings', '', null)}
          <NoRecording />
        </>
      );
    }

    if (comparing) {
      return (
        <>
          {header(
            'Two recordings compared',
            `${before.about} before, ${after.about} after`,
            <>
              <IconButton
                icon="swap"
                name="Swap the two"
                keys="X"
                onPress={() => {
                  setSides(sides && { before: sides.after, after: sides.before });
                }}
              />
              <IconButton
                icon="copy"
                name="Copy as text"
                keys="Ctrl+C"
                disabled={!compared}
                onPress={copyShown}
              />
              <IconButton
                icon="close"
                name="Stop comparing"
                keys="Esc"
                onPress={() => {
                  setSides(undefined);
                }}
              />
            </>,
          )}
          <Compare
            key={`${String(before.ids[0])} ${String(after.ids[0])}`}
            sides={choices}
            before={before}
            after={after}
            onSides={(old, young) => {
              setSides({ before: String(old.ids[0]), after: String(young.ids[0]) });
            }}
            onReport={setCompared}
          />
        </>
      );
    }

    const title = listed ? day(Date.parse(listed.started)) : 'Sessions';

    if (!read) {
      return (
        <>
          {header(title, listed ? journeyOf(listed) : '', null)}
          <div className="alone" role="status">
            {shown && 'failed' in shown ? <h2>{shown.failed}</h2> : <p>Reading the recording…</p>}
          </div>
        </>
      );
    }

    const { recording, report, lanes, stretch } = read;

    return (
      <>
        {header(
          title,
          aboutOf(recording, listed),
          <>
            <div role="group" aria-label="Views" className="views">
              {VIEWS.map(({ view: one, icon, name }, i) => (
                <IconButton
                  key={one}
                  icon={icon}
                  name={name}
                  keys={String(i + 1)}
                  pressed={one === view}
                  onPress={() => {
                    setView(one);
                  }}
                />
              ))}
            </div>
            <span className="divider" />
            <IconButton icon="compare" name="Compare with…" keys="C" onPress={compare} />
            <IconButton
              icon="pin"
              name={listed?.pinned === true ? 'Stop keeping this recording' : 'Keep this recording'}
              keys="P"
              pressed={listed?.pinned === true}
              disabled={!listed}
              onPress={() => {
                if (listed) {
                  pin(listed);
                }
              }}
            />
            <IconButton
              icon="out"
              name="Copy the report, or export"
              keys="Ctrl+E"
              pressed={panel === 'out'}
              onPress={() => {
                setPanel(panel === 'out' ? undefined : 'out');
              }}
            />
          </>,
        )}
        <Figures recording={recording} report={report} />
        <CutShort recording={recording} running={listed?.running === true} />
        <Strip
          lanes={lanes}
          findings={findings}
          chosen={finding?.number}
          stretch={stretch}
          followed={view === 'timeline'}
          onChoose={choose}
          onGo={() => {
            setView('timeline');
          }}
        />
        {view === 'findings' &&
          (finding ? (
            <div className="split">
              <FindingList
                findings={findings}
                started={recording.info.started}
                chosen={finding.number}
                onChoose={choose}
              />
              <Proof
                key={finding.number}
                recording={recording}
                lanes={lanes}
                finding={finding}
                time={timeShown}
                onTime={setTime}
                onTimeline={() => {
                  showOnTimeline();
                }}
                onCopy={copyShown}
              />
            </div>
          ) : (
            <NothingSlow recording={recording} report={report} />
          ))}
        {view === 'timeline' && (
          <Timeline
            recording={recording}
            lanes={lanes}
            stretch={stretch}
            picked={picked}
            onPick={setPicked}
          />
        )}
        {view === 'operations' && <Operations recording={recording} report={report} />}
      </>
    );
  };

  return (
    <main className="session-window">
      {body()}
      {panel === 'list' && recordings && (
        <RecordingList
          recordings={recordings}
          open={id}
          onOpen={open}
          onPin={pin}
          onDelete={remove}
          onClose={() => {
            setPanel(undefined);
          }}
        />
      )}
      {panel === 'out' && read && (
        <OutPanel
          onReport={() => {
            copy(reportMarkdown(read.report, { command }), 'The report');
          }}
          onCommand={() => {
            copy(`pnpm session export ${read.id}`, 'The command');
          }}
          onClose={() => {
            setPanel(undefined);
          }}
        />
      )}
      <div className="said" role="status">
        {said !== undefined && (
          <span>
            <Glyph name="ok" px={14} />
            {said}
          </span>
        )}
      </div>
    </main>
  );
}

// What the recording says of itself, after its date
function aboutOf(recording: Recording, listed: Listed | undefined): string {
  const { info, spans } = recording;
  const objects = spans.reduce(
    (most, span) =>
      span.name.startsWith('open ')
        ? Math.max(most, Number(span.attributes['applied.objects'] ?? 0))
        : most,
    0,
  );
  const rate = Number(info.machine['rate']);

  return [
    listed ? journeyOf(listed) : '',
    objects > 0 ? `${count(objects)} object${objects === 1 ? '' : 's'}` : '',
    rate > 0 ? `${rate.toFixed(0)} Hz` : '',
    info.app.version,
    info.app.commit.slice(0, 8),
  ]
    .filter((word) => word !== '')
    .join(' · ');
}

const highest = ({ series }: Recording, name: string): number =>
  (series.find((one) => one.name === name)?.values ?? []).reduce(
    (most, value) => Math.max(most, value),
    0,
  );

// The six figures of the session (item 9)
function Figures({ recording, report }: { recording: Recording; report: Report }): ReactElement {
  const { figures } = report;
  const longest = recording.frames.interval.reduce((most, value) => Math.max(most, value), 0);
  const opening = recording.spans.find((span) => span.name.startsWith('open '));
  const preview = Number(opening?.attributes['applied.preview_ms'] ?? 0);
  const page = highest(recording, 'applied.page.memory');
  const served = highest(recording, 'applied.server.memory');
  const all: [string, string][] = [
    [clock(figures.length), 'long'],
    [count(figures.frames), 'frames shown'],
    [count(figures.late), figures.frames > 0 ? `late, ${duration(longest)} at worst` : 'late'],
    figures.open === undefined
      ? ['–', 'opening not recorded']
      : [
          duration(figures.open),
          preview > 0 ? `to open, seen at ${preview.toFixed(0)}` : 'to open',
        ],
    figures.worst
      ? [duration(figures.worst.wait), 'worst wait after an action']
      : ['–', 'no action recorded'],
    page > 0
      ? [size(page), `at most${served > 0 ? `, server ${size(served)}` : ''}`]
      : [served > 0 ? size(served) : '–', served > 0 ? 'server, at most' : 'memory not recorded'],
  ];

  return (
    <div role="group" aria-label="Figures" className="figures">
      {all.map(([value, name]) => (
        <div key={name}>
          <b>{value}</b>
          <span className="muted small">{name}</span>
        </div>
      ))}
    </div>
  );
}

// A recording that is not whole says so before its figures are believed
function CutShort({
  recording,
  running,
}: {
  recording: Recording;
  running: boolean;
}): ReactElement | null {
  const { cut, info } = recording;
  const lost = [
    cut.session ? 'what it says of itself' : '',
    cut.lines > 0
      ? `${String(cut.lines)} line${cut.lines === 1 ? '' : 's'} of actions, requests or memory`
      : '',
    cut.blocks > 0 ? 'the last frames' : '',
  ].filter((part) => part !== '');
  const words = running
    ? 'Still being recorded: this is what was written when it was opened.'
    : lost.length > 0
      ? `Cut in the middle: ${lost.join(' and ')} could not be read and ${lost.length === 1 && cut.lines <= 1 ? 'is' : 'are'} left out. The rest is whole.`
      : info.stopped === ''
        ? 'It was never stopped (a crash?): its last two seconds may be missing.'
        : '';

  return words === '' ? null : (
    <div className="notice" role="note">
      <Glyph name="warning" />
      <div>{words}</div>
    </div>
  );
}
