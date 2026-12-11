// The app's only page (docs/specs/whiteboard-engine.md, functionality 1, 6 and 7, and
// engine-optimisation.md, functionality 1; docs/specs/interface-shell.md): the board filling the
// window, drawn as soon as its description is read (the engine streams the rest), the title card,
// the tool bar and the zoom controls floating over it; and the states where it cannot be shown:
// no board, the API failing, a browser without WebGL 2. With `?stats`, the stats overlay.
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { fetchDescription, type BoardDescription } from '../api/client.js';
import { IconLibrary } from '../ui/icon-library.js';
import { Inspector } from '../ui/inspector.js';
import { ToolBar } from '../ui/tool-bar.js';
import { TitleCard } from '../ui/title-card.js';
import { Crumbs } from '../ui/crumbs.js';
import { ZoomMenu } from '../ui/zoom-menu.js';
import { startBoard, ZOOM_STEP, type BoardEngine } from './board-engine.js';
import type { ShellState } from './shell-store.js';
import { StatsOverlay } from './stats-overlay.js';

/**
 * BoardPageDependencies
 *
 * Usage:  what the page calls, replaced by fakes in the tests.
 * Fields:
 *   - loadBoard:  the board's description (GET /v1/board), null when empty
 *   - startBoard: the engine drawing the board in a host element; it fails without WebGL 2
 */
export interface BoardPageDependencies {
  loadBoard: (signal: AbortSignal) => Promise<BoardDescription | null>;
  startBoard: (host: HTMLElement, board: BoardDescription) => Promise<BoardEngine>;
}

// The page's state: what it shows
type PageState =
  | { kind: 'loading' }
  | { kind: 'ready'; engine: BoardEngine }
  | { kind: 'empty' }
  | { kind: 'failed' }
  | { kind: 'no-webgl' };

const defaultDependencies: BoardPageDependencies = {
  loadBoard: fetchDescription,
  startBoard,
};

/**
 * BoardPage
 *
 * Args:    dependencies: what the page calls; showStats: whether to show the stats overlay
 * Returns: the page
 */
export function BoardPage({
  dependencies = defaultDependencies,
  showStats = false,
}: {
  dependencies?: BoardPageDependencies;
  showStats?: boolean;
}): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PageState>({ kind: 'loading' });

  useEffect(() => {
    const element = host.current;
    const controller = new AbortController();
    let engine: BoardEngine | undefined;

    const show = async (): Promise<void> => {
      // No probe of WebGL 2 first: a context costs some 10 ms on the way to the preview, and the
      // engine's own fails the same way, below
      if (!element) {
        setState({ kind: 'no-webgl' });
        return;
      }

      setState({ kind: 'loading' });
      let board: BoardDescription | null;

      try {
        board = await dependencies.loadBoard(controller.signal);
      } catch {
        if (!controller.signal.aborted) {
          setState({ kind: 'failed' });
        }

        return;
      }

      if (!board) {
        setState({ kind: 'empty' });
        return;
      }

      try {
        engine = await dependencies.startBoard(element, board);
      } catch {
        setState({ kind: 'no-webgl' });
        return;
      }

      if (controller.signal.aborted) {
        engine.stop();
        return;
      }

      setState({ kind: 'ready', engine });
    };

    void show();

    return () => {
      controller.abort();
      engine?.stop();
    };
  }, [dependencies, attempt]);

  return (
    <main className="board-page">
      <div ref={host} className="board-host" data-testid="board-host" />
      {state.kind === 'ready' ? (
        <ShellOverBoard engine={state.engine} />
      ) : (
        <TitleCard title="" onRename={() => Promise.resolve()} save="saved" ready={false} />
      )}
      {state.kind === 'empty' && (
        <Message title="No board">
          The server describes none: restart it, it creates an empty one, or fill it with{' '}
          <code>pnpm seed --count 100000</code>, then reload the page.
        </Message>
      )}
      {state.kind === 'failed' && (
        <Message title="The board could not be loaded">
          The server does not answer or answered an error.
          <button
            type="button"
            onClick={() => {
              setAttempt((count) => count + 1);
            }}
          >
            Retry
          </button>
        </Message>
      )}
      {state.kind === 'no-webgl' && (
        <Message title="This browser cannot show the board">
          It needs WebGL 2: try a recent Chrome, Firefox or Edge.
        </Message>
      )}
      {showStats && state.kind === 'ready' && <StatsOverlay engine={state.engine} />}
    </main>
  );
}

// What the shell shows, from the engine's store
function useShell(engine: BoardEngine): ShellState {
  return useSyncExternalStore(engine.shell.subscribe, engine.shell.get);
}

// Over the board: the title card, the tool bar, the inspector while bricks are selected, the zoom
// menu, the hint of an empty board. The interface hidden (docs/specs/zoom-menu.md) leaves the zoom
// menu alone.
// The page's title follows the board's. A control pressed gives the keyboard back to the board
function ShellOverBoard({ engine }: { engine: BoardEngine }): ReactElement {
  const shell = useShell(engine);

  useEffect(() => {
    document.title = shell.title;
  }, [shell.title]);

  const inspector = useSyncExternalStore(engine.inspector.subscribe, engine.inspector.get);
  // An inspector's press gives the keyboard back to the board, unless a text is open: it keeps it
  const keyboardBack = (): void => {
    if (engine.selection.editing === undefined) {
      engine.focus();
    }
  };

  return (
    <>
      {!shell.uiHidden && (
        <>
          <TitleCard title={shell.title} onRename={engine.rename} save={shell.save} ready />
          <Crumbs
            path={shell.path}
            onGo={(space) => {
              engine.goTo(space);
              engine.focus();
            }}
          />
          <ToolBar
            tool={shell.tool}
            onTool={(tool) => {
              engine.closeLibrary();
              engine.setTool(tool);
              engine.focus();
            }}
            library={shell.library !== 'closed'}
            onLibrary={() => {
              if (shell.library === 'closed') {
                engine.openLibrary('add');
              } else {
                engine.closeLibrary();
                engine.focus();
              }
            }}
          />
          {/* The icon library (docs/specs/icon-library.md): a pick placed at the view's centre,
              the card then closed, or replacing the icon selected */}
          {shell.library !== 'closed' && (
            <IconLibrary
              title={shell.library === 'replace' ? 'Replace icon' : 'Icon library'}
              verb={shell.library === 'replace' ? 'Replace' : 'Place'}
              onPick={(name) => {
                if (shell.library === 'replace') {
                  engine.replaceIcon(name);
                } else {
                  engine.placeIcon(name);
                }

                engine.closeLibrary();
                engine.focus();
              }}
              onClose={() => {
                engine.closeLibrary();
                engine.focus();
              }}
            />
          )}
        </>
      )}
      {inspector && !shell.uiHidden && (
        <Inspector
          state={inspector}
          onEdit={(property, value) => {
            engine.edit(property, value);
            keyboardBack();
          }}
          onDuplicate={() => {
            engine.duplicate();
            keyboardBack();
          }}
          onLock={() => {
            engine.toggleLock();
            keyboardBack();
          }}
          onOriginalProportions={() => {
            engine.originalProportions();
            keyboardBack();
          }}
          onReplaceIcon={() => {
            engine.openLibrary('replace');
          }}
          onPortal={(action) => {
            engine.portalAction(action);
            keyboardBack();
          }}
          onDelete={() => {
            engine.removeSelected();
            keyboardBack();
          }}
          onOrder={(command) => {
            engine.stack(command);
            keyboardBack();
          }}
          orderable={engine.stackable}
          onGroup={(action) => {
            if (action === 'group') {
              engine.group();
            } else {
              engine.ungroup();
            }

            keyboardBack();
          }}
          onDone={engine.focus}
        />
      )}
      <ZoomMenu
        zoom={shell.zoom}
        hand={shell.tool === 'hand'}
        hasSelection={shell.hasSelection}
        uiHidden={shell.uiHidden}
        onStep={(direction) => {
          engine.zoomBy(direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
        }}
        onZoomTo={engine.zoomTo}
        onHand={() => {
          engine.setTool(shell.tool === 'hand' ? 'select' : 'hand');
        }}
        onFitAll={engine.fitAll}
        onFitSelection={engine.zoomToSelection}
        onToggleUi={() => {
          engine.setUiHidden(!shell.uiHidden);
        }}
        onDone={engine.focus}
      />
      {/* Part of the board the page cannot read: said, rather than left blurred */}
      {shell.unreadable && (
        <div className="board-banner" role="alert">
          <span>
            Part of the board could not be read. Reload the page; if it stays, the app and the
            server are not the same version.
          </span>
          <button
            type="button"
            onClick={() => {
              window.location.reload();
            }}
          >
            Reload
          </button>
        </div>
      )}
      {shell.empty && !shell.uiHidden && (
        <p className="empty-hint">
          The board is empty. Choose Rectangle (R) to draw a first brick.
        </p>
      )}
    </>
  );
}

/**
 * Message
 *
 * Args:    title: what happened; children: what to do
 * Returns: a message in the middle of the page
 */
function Message({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <div className="board-message" role="alert">
      <p className="board-message-title">{title}</p>
      <p>{children}</p>
    </div>
  );
}
