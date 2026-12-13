// A note's page (docs/specs/notes.md, Key functionality 2, 6): its title and date at the top of a
// column 720 px wide at most, then its text in the Markdown editor taken over from workbench. The
// editor is a chunk of its own, loaded when a note first opens, so a whiteboard's first paint does
// not carry it. The text is saved 600 ms after the last key, when the note is left, and as the
// window closes, each save naming the revision it was made from: one made from an older text
// (another window saved first) is refused, and a bar over the note offers to keep this window's
// text or take the other's. Where the note was scrolled to is kept in the browser's history
// entry, so Back and Forward bring the note back where it was left. While shown, the note reads
// its revision every 2 s and, untouched since its last save, takes a newer text at once: an
// agent's (docs/specs/mcp.md, Key functionality 7) or another window's.
import type { InkTool } from '../notes/ink-view.js';
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { readNote, writeNote, type NotebookPage, type NoteText } from '../api/notebook.js';
import type { SaveState } from '../board/shell-store.js';
import { plainExcerpt } from '../board/board-portals.js';
import { originalUrl, uploadImage } from '../board/images.js';
import type { NoteCommands } from '../notes/MarkdownEditor.js';
import { PageHeader } from './page-header.js';

/** How long the text waits after the last key before it is saved, in ms. */
export const NOTE_SAVE_WAIT_MS = 600;

/** How often a note shown reads its revision, to take a newer text it has not touched, in ms. */
export const NOTE_POLL_MS = 2000;

// How long the scroll waits after it stops before it is written into the history entry: the
// browsers limit how often an entry is replaced
const SCROLL_KEEP_WAIT_MS = 150;

/**
 * keptScroll
 *
 * Args:    id: a note's page; state: a history entry's state (the current one by default)
 * Returns: where that note was scrolled to when its entry was left, 0 when the entry is another
 *          page's or kept none
 */
export function keptScroll(id: number, state: unknown = window.history.state): number {
  if (typeof state !== 'object' || state === null) {
    return 0;
  }

  const { noteScroll } = state as { noteScroll?: { page?: unknown; top?: unknown } };
  return noteScroll?.page === id && typeof noteScroll.top === 'number' ? noteScroll.top : 0;
}

// The editor, loaded with its own chunk (CodeMirror, KaTeX) when a note first opens
const MarkdownEditor = lazy(() =>
  import('../notes/MarkdownEditor.js').then((module) => ({ default: module.MarkdownEditor })),
);

/**
 * NotePage
 *
 * Args:
 *   - page:       the note's page
 *   - pages:      every page of the project, for its links and cards
 *   - pageThumb:  a whiteboard's thumbnail by its region, for its card
 *   - reveal:     words to select once the text is shown (a search's result), if any
 *   - onRename:   a new title saved (rejects when refused)
 *   - onOpenPage: a link or a card pressed: that page opened
 *   - onSave:     the saving's state, for the title bar
 *   - onReady:    the editor's commands, for the ribbon; undefined as the note goes
 *   - inkTool:    what a press does on the note (select, draw, erase) and the Pencil's settings
 *
 * Returns: the note's page
 */
export function NotePage({
  page,
  pages,
  pageThumb,
  reveal,
  onRename,
  onOpenPage,
  onSave,
  onReady,
  inkTool,
}: {
  page: NotebookPage;
  pages: readonly NotebookPage[];
  pageThumb: (region: number) => string | undefined;
  reveal?: string | undefined;
  onRename: (title: string) => Promise<void>;
  onOpenPage: (id: number) => void;
  onSave: (state: SaveState) => void;
  onReady?: ((commands: NoteCommands | undefined) => void) | undefined;
  inkTool?: InkTool | undefined;
}): ReactElement {
  const [loaded, setLoaded] = useState<NoteText>();
  const [failed, setFailed] = useState(false);
  const [conflict, setConflict] = useState<NoteText>();
  // The editor shown again from a text (Take theirs): its key changes so it starts over
  const [generation, setGeneration] = useState(0);
  const commands = useRef<NoteCommands>(undefined);
  // The text as typed, the revision it stands on, and whether it differs from the one saved
  const typed = useRef<NoteText>({ text: '', revision: 0 });
  const dirty = useRef(false);
  // Refused for a newer revision: no save again until the person chooses
  const held = useRef(false);
  const timer = useRef<number>(undefined);
  const sending = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const scrollTimer = useRef<number>(undefined);
  const id = page.id;

  // The scroll written into the history entry once it stops, named by the note: the entry keeps
  // what the board wrote in it (its depth)
  const keepScroll = (): void => {
    window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => {
      const state: unknown = window.history.state;
      const top = scroller.current?.scrollTop ?? 0;
      const kept = typeof state === 'object' && state !== null ? state : {};
      window.history.replaceState({ ...kept, noteScroll: { page: id, top } }, '');
    }, SCROLL_KEEP_WAIT_MS);
  };

  useEffect(
    () => () => {
      window.clearTimeout(scrollTimer.current);
    },
    [],
  );

  // Back to where the note was left, once its text is laid out; again at the next frames, as its
  // pictures, formulas and cards take their heights
  const restoreScroll = (): void => {
    const top = keptScroll(id);

    if (top <= 0) {
      return;
    }

    let frames = 3;
    const apply = (): void => {
      if (scroller.current) {
        scroller.current.scrollTop = top;
      }

      frames -= 1;

      if (frames > 0) {
        requestAnimationFrame(apply);
      }
    };
    apply();
  };

  useEffect(() => {
    let live = true;
    readNote(id).then(
      (note) => {
        if (live) {
          typed.current = note;
          setLoaded(note);
        }
      },
      () => {
        if (live) {
          setFailed(true);
        }
      },
    );

    return () => {
      live = false;
    };
  }, [id]);

  // A newer text taken while nothing typed here waits: read every 2 s while the window is seen
  useEffect(() => {
    if (!loaded) {
      return undefined;
    }

    let live = true;
    const untouched = (): boolean => !dirty.current && !sending.current && !held.current;
    const poll = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || !untouched()) {
        return;
      }

      readNote(id).then(
        (note) => {
          // Typed meanwhile: the person's text wins, and its save meets the newer one
          if (live && untouched() && note.revision > typed.current.revision) {
            typed.current = note;
            setLoaded(note);
            setGeneration((at) => at + 1);
          }
        },
        () => undefined,
      );
    }, NOTE_POLL_MS);

    return () => {
      live = false;
      window.clearInterval(poll);
    };
  }, [id, loaded]);

  // A save of what is typed, unless one is on its way (it saves again after, if needed)
  const save = async (keepalive = false): Promise<void> => {
    window.clearTimeout(timer.current);

    if (!dirty.current || sending.current) {
      return;
    }

    sending.current = true;
    dirty.current = false;
    const sent = typed.current;
    onSave('saving');

    try {
      const answer = await writeNote(id, sent, keepalive);

      if ('saved' in answer) {
        typed.current = { ...typed.current, revision: answer.saved };
        // Typed again while the save was on its way: the ref changed across the await
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        onSave(dirty.current ? 'saving' : 'saved');
      } else {
        // Another window saved first: kept as typed here until the person chooses
        dirty.current = true;
        held.current = true;
        setConflict(answer.stale);
        onSave('failed');
      }
    } catch {
      dirty.current = true;
      onSave('failed');
    } finally {
      sending.current = false;
    }

    if (dirty.current && !keepalive && !held.current) {
      timer.current = window.setTimeout(() => void save(), NOTE_SAVE_WAIT_MS);
    }
  };
  const saveRef = useRef(save);

  // The latest save, for the listeners set before it
  useLayoutEffect(() => {
    saveRef.current = save;
  });

  // Left (another page) or closed: what is not saved yet is sent, even as the window goes
  useEffect(() => {
    const onHide = (): void => {
      void saveRef.current(true);
    };
    window.addEventListener('pagehide', onHide);

    return () => {
      window.removeEventListener('pagehide', onHide);
      void saveRef.current(true);
    };
  }, [id]);

  // The search's words selected once the editor is there
  useEffect(() => {
    if (reveal && loaded) {
      commands.current?.reveal(reveal);
    }
  }, [reveal, loaded, generation]);

  useEffect(
    () => () => {
      onReady?.(undefined);
    },
    [onReady],
  );

  const keepMine = (): void => {
    if (!conflict) {
      return;
    }

    // This window's text written over the other's: from the revision it is at now
    typed.current = { ...typed.current, revision: conflict.revision };
    setConflict(undefined);
    held.current = false;
    dirty.current = true;
    void save();
  };

  const takeTheirs = (): void => {
    if (!conflict) {
      return;
    }

    typed.current = conflict;
    dirty.current = false;
    held.current = false;
    setConflict(undefined);
    setLoaded(conflict);
    setGeneration((at) => at + 1);
    onSave('saved');
  };

  return (
    <div className="note-page" data-testid="note-page" ref={scroller} onScroll={keepScroll}>
      <div className="note-column">
        <PageHeader title={page.title} created={page.created} onRename={onRename} />
        {conflict && (
          <div className="note-conflict" role="alert">
            <span>This note was changed in another window.</span>
            <button type="button" onClick={keepMine}>
              Keep mine
            </button>
            <button type="button" onClick={takeTheirs}>
              Take theirs
            </button>
          </div>
        )}
        {failed && (
          <p className="note-failed" role="alert">
            This note could not be read. Reload the page to try again.
          </p>
        )}
        {loaded && (
          <Suspense fallback={<p className="note-loading">Loading…</p>}>
            <MarkdownEditor
              key={`${String(id)}-${String(generation)}`}
              text={loaded.text}
              ink={loaded.ink ?? []}
              inkTool={inkTool}
              placeholder="Type / for blocks"
              pages={pages.map((entry) => ({
                id: entry.id,
                title: entry.title,
                // A diagram page is a board: a note links to it and shows it as a whiteboard
                kind: entry.kind === 'note' ? 'note' : 'whiteboard',
              }))}
              pageCard={(card) => {
                const shown = pages.find((entry) => entry.id === card);

                if (!shown) {
                  return undefined;
                }

                const thumb = shown.kind !== 'note' ? pageThumb(shown.region) : undefined;
                return {
                  title: shown.title,
                  kind: shown.kind === 'note' ? 'note' : 'whiteboard',
                  ...(thumb === undefined ? {} : { thumb }),
                  // A note's first lines as plain text, as its card on a whiteboard shows them
                  ...(shown.excerpt === undefined ? {} : { excerpt: plainExcerpt(shown.excerpt) }),
                };
              }}
              onOpenPage={(target) => {
                void save();
                onOpenPage(target);
              }}
              uploadImage={async (file) => {
                // Stored once in the project's file, as the board's pictures are (images.md)
                const { hash } = await uploadImage(file, () => undefined);
                return originalUrl(hash);
              }}
              onReady={(ready) => {
                commands.current = ready;
                onReady?.(ready);

                if (reveal) {
                  ready.reveal(reveal);
                } else {
                  restoreScroll();
                }
              }}
              onChange={(text, ink) => {
                typed.current = { ...typed.current, text, ink };
                dirty.current = true;
                onSave('saving');
                window.clearTimeout(timer.current);

                if (!held.current) {
                  timer.current = window.setTimeout(() => void save(), NOTE_SAVE_WAIT_MS);
                }
              }}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}
