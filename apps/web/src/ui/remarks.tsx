// The remarks on the board and in the page's inspector (docs/specs/variables-and-prefabs.md, step
// 7). On the board: a small round mark of one size at every zoom on each open remark's object, for
// those in view alone, following its object; a press opens its card (its text, who wrote it and
// when, its answers, a field to answer, Done, Delete); the card of a remark being written. These
// are HTML over the canvas, never drawn by the engine: no chunk, preview, thumbnail nor Play shows
// them, and a page without remarks runs no frame loop for them. While Play runs or the interface is
// hidden, the layer is kept but not displayed, so that the card open and the text being written are
// back as they were after. In the page's inspector: the list of the page's remarks, the open ones
// then those done, a press flying to one, the marks shown or hidden in one press.
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import type { Remark } from '../api/remarks.js';
import type { BoardEngine } from '../board/board-engine.js';
import { boardToScreen, type Point } from '../board/camera.js';
import type { RemarkStore } from '../board/remarks.js';
import {
  CloseRemarkIcon,
  DeleteRemarkIcon,
  DoneIcon,
  RemarkIcon,
  RemarksHiddenIcon,
  ReopenIcon,
  SendRemarkIcon,
} from './remark-icons.js';
import './remarks.css';

// A mark's size and the step between two marks of one object, in CSS pixels
const MARK_PX = 22;
const MARK_STEP_PX = 26;
// How far past the window's edge a mark is still placed (half of it may show)
const EDGE_PX = MARK_PX;

/**
 * RemarkEngine
 *
 * Usage:  what the remarks use of the engine (the engine itself fits).
 */
export type RemarkEngine = Pick<
  BoardEngine,
  'remarks' | 'view' | 'viewport' | 'focus' | 'showRemark' | 'addRemark' | 'play'
>;

/**
 * authorOf
 *
 * Args:    remark: one remark
 * Returns: who wrote it, as the card says it: "You" for the person, the agent's name otherwise
 */
export function authorOf(remark: Pick<Remark, 'agent' | 'author'>): string {
  if (!remark.agent) {
    return 'You';
  }

  return remark.author === '' ? 'Agent' : remark.author;
}

/**
 * dayOf
 *
 * Args:    day: an ISO time; now: the time now
 * Returns: "10:42" today, "17 Dec" this year, "17 Dec 2025" before
 */
export function dayOf(day: string, now = new Date()): string {
  const date = new Date(day);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

// A mark placed on the screen: its remark's id, its text, who wrote it, its point
interface Placed {
  id: number;
  text: string;
  agent: boolean;
  x: number;
  y: number;
}

// Two lists of marks the same
const samePlaced = (a: readonly Placed[], b: readonly Placed[]): boolean =>
  a.length === b.length &&
  a.every(
    (one, i) =>
      one.id === b[i]?.id && one.x === b[i].x && one.y === b[i].y && one.text === b[i].text,
  );

const samePoint = (a: Point | undefined, b: Point | undefined): boolean =>
  a === b || (a?.x === b?.x && a?.y === b?.y && a !== undefined);

/**
 * RemarkLayer
 *
 * Args:    engine: the board's (RemarkEngine); hidden: whether the interface is hidden
 * Returns: the marks of the open remarks in view, the card of the one open and the card of the one
 *          being written, over the board; placed again at each frame while there is any. Nothing is
 *          displayed nor placed while the interface is hidden, nor in Play, even with the interface
 *          shown again under it
 */
export function RemarkLayer({
  engine,
  hidden,
}: {
  engine: RemarkEngine;
  hidden: boolean;
}): ReactElement | null {
  const store = engine.remarks;
  const state = useSyncExternalStore(store.subscribe, store.get);
  const { playing } = useSyncExternalStore(engine.play.subscribe, engine.play.get);
  const off = hidden || playing;
  const [placed, setPlaced] = useState<readonly Placed[]>([]);
  const [openAt, setOpenAt] = useState<Point | undefined>();
  const [draftAt, setDraftAt] = useState<Point | undefined>();
  const busy = state.remarks.length > 0 || state.draft !== undefined;

  useEffect(() => {
    // A page without remarks, or with them hidden, runs no loop; what was placed is not shown
    if (!busy || off) {
      return undefined;
    }

    let frame = 0;
    // What the layer holds from before it was hidden is out of date: the first frame sets all of it
    let first = true;
    let last: readonly Placed[] = [];
    let lastOpen: Point | undefined;
    let lastDraft: Point | undefined;
    const screen = (at: Point, rank: number): Point => {
      const point = boardToScreen(engine.view, engine.viewport, at);
      return { x: Math.round(point.x - rank * MARK_STEP_PX), y: Math.round(point.y) };
    };
    const within = (point: Point): boolean => {
      const { width, height } = engine.viewport;
      return (
        point.x > -EDGE_PX &&
        point.y > -EDGE_PX &&
        point.x < width + EDGE_PX &&
        point.y < height + EDGE_PX
      );
    };
    const place = (): void => {
      const next: Placed[] = [];

      for (const mark of store.marks()) {
        const point = screen(mark.at, mark.rank);

        if (within(point)) {
          next.push({
            id: mark.remark.id,
            text: mark.remark.text,
            agent: mark.remark.agent,
            ...point,
          });
        }
      }

      if (first || !samePlaced(next, last)) {
        last = next;
        setPlaced(next);
      }

      const { open } = store.get();
      const remark =
        open === undefined ? undefined : store.get().remarks.find((one) => one.id === open);
      const at = remark && store.pointOf(remark);
      const openPoint = at && screen(at, at.rank);

      if (first || !samePoint(openPoint, lastOpen)) {
        lastOpen = openPoint;
        setOpenAt(openPoint);
      }

      const draft = store.draftPoint();
      const draftPoint = draft && screen(draft, 0);

      if (first || !samePoint(draftPoint, lastDraft)) {
        lastDraft = draftPoint;
        setDraftAt(draftPoint);
      }

      first = false;
      frame = requestAnimationFrame(place);
    };

    place();

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [busy, engine, off, store]);

  if (!busy) {
    return null;
  }

  const open =
    state.open === undefined ? undefined : state.remarks.find((one) => one.id === state.open);

  return (
    <div className="remark-layer" data-testid="remark-layer" hidden={off}>
      {state.shown &&
        !off &&
        placed.map((mark) => (
          <button
            key={mark.id}
            type="button"
            className="remark-mark"
            data-agent={mark.agent || undefined}
            data-open={mark.id === state.open || undefined}
            data-remark={mark.id}
            style={{ transform: `translate(${String(mark.x)}px, ${String(mark.y - MARK_PX)}px)` }}
            aria-label={`Remark: ${mark.text}`}
            title={mark.text}
            onPointerDown={(event) => {
              event.stopPropagation();
            }}
            onClick={() => {
              store.openCard(mark.id === state.open ? undefined : mark.id);
            }}
          >
            <RemarkIcon />
          </button>
        ))}
      {open && openAt && (
        <RemarkCard
          key={open.id}
          remark={open}
          answers={state.remarks.filter((one) => one.answers === open.id)}
          at={openAt}
          width={engine.viewport.width}
          store={store}
          onClose={() => {
            store.openCard(undefined);
            engine.focus();
          }}
        />
      )}
      {state.draft && draftAt && (
        <DraftCard
          at={draftAt}
          width={engine.viewport.width}
          store={store}
          onClose={() => {
            store.cancelDraft();
            engine.focus();
          }}
        />
      )}
    </div>
  );
}

// A card's width, as the CSS has it
const CARD_PX = 280;

// Where a card stands: to the right of its mark, or to its left where the board ends before it
const cardStyle = (at: Point, width: number): { left: number; top: number } => ({
  left:
    at.x + MARK_PX + 8 + CARD_PX <= width - 8
      ? at.x + MARK_PX + 8
      : Math.max(8, at.x - 8 - CARD_PX),
  top: Math.max(8, at.y - MARK_PX),
});

// Enter sends, Shift+Enter makes a line; Escape closes
const keysOf =
  (send: () => void, close: () => void, done?: () => void) =>
  (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && done) {
      event.preventDefault();
      done();
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

function RemarkCard({
  remark,
  answers,
  at,
  width,
  store,
  onClose,
}: {
  remark: Remark;
  answers: readonly Remark[];
  at: Point;
  width: number;
  store: RemarkStore;
  onClose: () => void;
}): ReactElement {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const send = (): void => {
    const answer = text;

    if (answer.trim() !== '') {
      setText('');
      void store.answer(remark.id, answer);
    }
  };
  const done = (): void => {
    void store.finish(remark.id, !remark.done);

    if (!remark.done) {
      onClose();
    }
  };

  useEffect(() => {
    field.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section
      className="remark-card"
      role="dialog"
      aria-label="Remark"
      style={cardStyle(at, width)}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
    >
      <div className="remark-card-head">
        <span className="remark-card-who">{authorOf(remark)}</span>
        <span className="remark-card-day">{dayOf(remark.day)}</span>
        {remark.done && <span className="remark-card-done">Done</span>}
        <span className="remark-card-tools">
          <button
            type="button"
            className="remark-tool"
            aria-label={remark.done ? 'Open again' : 'Done'}
            title={remark.done ? 'Open again (Ctrl+Enter)' : 'Done (Ctrl+Enter)'}
            onClick={done}
          >
            {remark.done ? <ReopenIcon /> : <DoneIcon />}
          </button>
          <button
            type="button"
            className="remark-tool"
            aria-label="Delete remark"
            title="Delete remark"
            onClick={() => {
              void store.remove(remark.id);
              onClose();
            }}
          >
            <DeleteRemarkIcon />
          </button>
          <button
            type="button"
            className="remark-tool"
            aria-label="Close"
            title="Close (Escape)"
            onClick={onClose}
          >
            <CloseRemarkIcon />
          </button>
        </span>
      </div>
      <p className="remark-card-text">{remark.text}</p>
      {answers.length > 0 && (
        <ol className="remark-answers">
          {answers.map((answer) => (
            <li key={answer.id}>
              <span className="remark-card-who">{authorOf(answer)}</span>
              <span className="remark-card-day">{dayOf(answer.day)}</span>
              <p className="remark-card-text">{answer.text}</p>
            </li>
          ))}
        </ol>
      )}
      <div className="remark-card-field">
        <textarea
          ref={field}
          rows={1}
          value={text}
          placeholder="Answer…"
          aria-label="Answer"
          maxLength={2000}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={keysOf(send, onClose, done)}
        />
        <button
          type="button"
          className="remark-tool"
          aria-label="Answer"
          title="Answer (Enter)"
          disabled={text.trim() === ''}
          onClick={send}
        >
          <SendRemarkIcon />
        </button>
      </div>
    </section>
  );
}

function DraftCard({
  at,
  width,
  store,
  onClose,
}: {
  at: Point;
  width: number;
  store: RemarkStore;
  onClose: () => void;
}): ReactElement {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const send = (): void => {
    if (text.trim() === '' || sending) {
      return;
    }

    setSending(true);
    void store.write(text).finally(() => {
      setSending(false);
    });
  };

  useEffect(() => {
    field.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section
      className="remark-card"
      role="dialog"
      aria-label="New remark"
      style={cardStyle(at, width)}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
    >
      <div className="remark-card-field">
        <textarea
          ref={field}
          rows={2}
          value={text}
          placeholder="What should it do, or what is wrong?"
          aria-label="Remark"
          maxLength={2000}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={keysOf(send, onClose)}
        />
      </div>
      <div className="remark-card-foot">
        <button
          type="button"
          className="remark-text-button"
          title="Cancel (Escape)"
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          className="remark-text-button remark-primary"
          title="Add remark (Enter)"
          disabled={text.trim() === '' || sending}
          onClick={send}
        >
          <RemarkIcon />
          Add remark
        </button>
      </div>
    </section>
  );
}

/**
 * RemarkList
 *
 * Args:    engine: the board's (RemarkEngine)
 * Returns: the page's inspector's "Remarks": the open remarks, then those done folded under a line,
 *          each a press flying to it; the marks shown or hidden; "Add remark"
 */
export function RemarkList({ engine }: { engine: RemarkEngine }): ReactElement {
  const store = engine.remarks;
  const state = useSyncExternalStore(store.subscribe, store.get);
  const [doneShown, setDoneShown] = useState(false);
  const firsts = state.remarks.filter((remark) => remark.answers === null);
  const open = firsts.filter((remark) => !remark.done);
  const done = firsts.filter((remark) => remark.done);
  const answersOf = (id: number): number =>
    state.remarks.filter((remark) => remark.answers === id).length;
  const row = (remark: Remark): ReactElement => {
    const count = answersOf(remark.id);

    return (
      <li key={remark.id}>
        <button
          type="button"
          className="remark-row"
          data-done={remark.done || undefined}
          title="Go to this remark"
          onClick={() => {
            engine.showRemark(remark.id);
          }}
        >
          <span className="remark-row-mark" data-agent={remark.agent || undefined}>
            <RemarkIcon />
          </span>
          <span className="remark-row-body">
            <span className="remark-row-text">{remark.text}</span>
            <span className="remark-row-who">
              {authorOf(remark)} · {dayOf(remark.day)}
              {count > 0 && ` · ${String(count)} ${count === 1 ? 'answer' : 'answers'}`}
            </span>
          </span>
        </button>
        {!remark.done && (
          <button
            type="button"
            className="remark-tool"
            aria-label="Done"
            title="Done"
            onClick={() => {
              void store.finish(remark.id);
            }}
          >
            <DoneIcon />
          </button>
        )}
      </li>
    );
  };

  return (
    <section className="remark-list" aria-label="Remarks">
      <div className="remark-list-head">
        <span className="remark-list-title">
          Remarks{open.length > 0 && <span className="remark-count">{open.length}</span>}
        </span>
        <button
          type="button"
          className="remark-tool"
          aria-label={state.shown ? 'Hide remarks' : 'Show remarks'}
          aria-pressed={!state.shown}
          title={state.shown ? 'Hide remarks (Shift+M)' : 'Show remarks (Shift+M)'}
          onClick={() => {
            store.toggleShown();
          }}
        >
          {state.shown ? <RemarkIcon /> : <RemarksHiddenIcon />}
        </button>
        <button
          type="button"
          className="remark-tool"
          aria-label="Add remark"
          title="Add remark (Ctrl+Alt+M)"
          onClick={engine.addRemark}
        >
          <span className="remark-add">+</span>
        </button>
      </div>
      {firsts.length === 0 ? (
        <p className="remark-empty">No remarks. Add one on an object or a place with Ctrl+Alt+M.</p>
      ) : (
        <>
          {open.length > 0 && <ol className="remark-rows">{open.map(row)}</ol>}
          {done.length > 0 && (
            <>
              <button
                type="button"
                className="remark-done-toggle"
                aria-expanded={doneShown}
                onClick={() => {
                  setDoneShown(!doneShown);
                }}
              >
                {doneShown ? '▾' : '▸'} Done ({done.length})
              </button>
              {doneShown && <ol className="remark-rows">{done.map(row)}</ol>}
            </>
          )}
        </>
      )}
    </section>
  );
}
